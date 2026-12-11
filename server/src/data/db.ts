import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { SCHEMA, SCHEMA_VERSION } from "./schema";

type Param = SQLInputValue | boolean | undefined;

/**
 * Thin wrapper around SQLite (node:sqlite, built into Node.js).
 * Design decision D2: one embedded SQL database file on the hospital's own server instead of
 * PostgreSQL, so the pilot runs with `npm start` and no database server. All queries go through
 * the data access layer (store.ts), so switching to PostgreSQL only replaces this layer.
 */
export class Db {
  private sqlite: DatabaseSync;
  private statements = new Map<string, StatementSync>();
  private depth = 0;

  constructor(readonly file: string = ":memory:") {
    if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.sqlite = new DatabaseSync(file);
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    if (file !== ":memory:") this.sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    this.migrate();
  }

  private migrate() {
    this.sqlite.exec(SCHEMA);
    this.run("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', ?)", String(SCHEMA_VERSION));
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.sqlite.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  private static bind(params: Param[]): SQLInputValue[] {
    return params.map((p) => (p === undefined ? null : typeof p === "boolean" ? (p ? 1 : 0) : p));
  }

  run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number } {
    const r = this.stmt(sql).run(...Db.bind(params));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.stmt(sql).get(...Db.bind(params)) as T | undefined;
  }

  all<T>(sql: string, ...params: Param[]): T[] {
    return this.stmt(sql).all(...Db.bind(params)) as T[];
  }

  /** Runs fn in a transaction (nested calls join the outer transaction). */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.depth++;
    this.sqlite.exec("BEGIN");
    try {
      const result = fn();
      this.sqlite.exec("COMMIT");
      return result;
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    } finally {
      this.depth--;
    }
  }

  /**
   * Removes all data and recreates the schema. Only used by the demo mode to load a scenario;
   * it is not reachable when the demo mode is off.
   */
  reset() {
    this.statements.clear();
    this.sqlite.exec("PRAGMA foreign_keys = OFF;");
    const objects = this.sqlite.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger') AND name NOT LIKE 'sqlite_%'").all() as { type: string; name: string }[];
    for (const o of objects.filter((x) => x.type === "trigger")) this.sqlite.exec(`DROP TRIGGER IF EXISTS "${o.name}"`);
    for (const o of objects.filter((x) => x.type === "table")) this.sqlite.exec(`DROP TABLE IF EXISTS "${o.name}"`);
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  /** Writes a copy of the whole database to `file`. Only used by the demo mode to keep story snapshots. */
  snapshotTo(file: string) {
    this.sqlite.prepare("VACUUM INTO ?").run(file);
  }

  /**
   * Replaces all data with a snapshot written by snapshotTo (demo mode only): the presentation
   * restores a prepared moment of the story instead of replaying the night.
   */
  restoreFrom(file: string) {
    this.reset();
    this.sqlite.prepare("ATTACH DATABASE ? AS snap").run(file);
    try {
      this.sqlite.exec("PRAGMA foreign_keys = OFF;");
      const tables = this.sqlite.prepare("SELECT name FROM snap.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
      this.tx(() => {
        for (const t of tables) this.sqlite.exec(`INSERT OR REPLACE INTO main."${t.name}" SELECT * FROM snap."${t.name}"`);
      });
    } finally {
      this.sqlite.exec("PRAGMA foreign_keys = ON;");
      this.sqlite.exec("DETACH DATABASE snap");
    }
  }

  /** Columns of a table, used by the data minimisation test (C5-NF3). */
  columns(table: string): string[] {
    return (this.sqlite.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name);
  }

  exec(sql: string) {
    this.sqlite.exec(sql);
  }

  close() {
    this.statements.clear();
    this.sqlite.close();
  }
}
