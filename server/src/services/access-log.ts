import { createHash } from "node:crypto";
import { formatDate, formatTime } from "../../../shared/time";
import { ROLE_LABEL, type AccessAction, type AccessLogEntryDto, type AccessLogPatientDto, type AccessLogVerifyDto } from "../../../shared/types";
import type { AccessLogEntry, Actor, Id } from "../model";
import type { ServiceContext } from "./context";
import { patientDisplayName } from "./dto";
import { toCsv } from "./csv";

const GENESIS = "0".repeat(64);

export interface AccessQuery {
  patientId?: Id;
  from?: string;
  to?: string;
  limit?: number;
}

/**
 * C4-F4 Log and view patient data access, C5-NF2 complete access logging.
 * Entries are only ever appended: the database rejects UPDATE and DELETE on the table, and each
 * entry carries the hash of its predecessor, so a change made outside the application is detected.
 */
export class AccessLogService {
  constructor(private readonly ctx: ServiceContext) {}

  record(actor: Pick<Actor, "id" | "role">, patientId: Id | null, action: AccessAction, what: string, at: Date = this.ctx.clock.now()): AccessLogEntry {
    return this.ctx.store.tx(() => {
      const last = this.ctx.store.accessLog.last();
      const base = {
        seq: (last?.seq ?? 0) + 1, at: at.toISOString(), userId: actor.id, role: actor.role, patientId, action, what,
        prevHash: last?.hash ?? GENESIS,
      };
      const entry: AccessLogEntry = { ...base, hash: AccessLogService.hashOf(base) };
      this.ctx.store.accessLog.insert(entry);
      return entry;
    });
  }

  /** Logs one entry per patient, e.g. when the dashboard shows several patients at once. */
  recordMany(actor: Pick<Actor, "id" | "role">, patientIds: Id[], action: AccessAction, what: string) {
    this.ctx.store.tx(() => {
      for (const id of new Set(patientIds)) this.record(actor, id, action, what);
    });
  }

  static hashOf(e: Omit<AccessLogEntry, "hash">): string {
    return createHash("sha256")
      .update(JSON.stringify([e.seq, e.at, e.userId, e.role, e.patientId, e.action, e.what, e.prevHash]))
      .digest("hex");
  }

  verify(): AccessLogVerifyDto {
    const entries = this.ctx.store.accessLog.all();
    let prev = GENESIS;
    for (const e of entries) {
      const { hash, ...rest } = e;
      if (e.prevHash !== prev || AccessLogService.hashOf(rest) !== hash) return { valid: false, entries: entries.length, brokenAt: e.seq };
      prev = hash;
    }
    return { valid: true, entries: entries.length };
  }

  query(q: AccessQuery): AccessLogEntryDto[] {
    const users = new Map(this.ctx.store.users.all().map((u) => [u.id, u]));
    const patients = new Map(this.ctx.store.patients.all().map((p) => [p.id, p]));
    return this.ctx.store.accessLog.query(q.patientId ?? null, q.from ?? null, q.to ?? null, q.limit ?? 500).map((e) => {
      const u = users.get(e.userId);
      const p = e.patientId ? patients.get(e.patientId) : undefined;
      return {
        seq: e.seq, at: e.at, userName: u?.displayName ?? "Unknown user", username: u?.username ?? "", role: e.role,
        patientName: p ? patientDisplayName(p) : null, patientNumber: p?.patientNumber ?? null, action: e.action, what: e.what,
      };
    });
  }

  csv(q: AccessQuery): string {
    const rows = this.query({ ...q, limit: 100_000 }).reverse();
    return toCsv(
      ["Seq", "Date", "Time", "Staff member", "User name", "Role", "Patient number", "Patient", "Action", "What"],
      rows.map((r) => [r.seq, formatDate(r.at), formatTime(r.at, true), r.userName, r.username, ROLE_LABEL[r.role], r.patientNumber ?? "", r.patientName ?? "", r.action, r.what]),
    );
  }

  /** Patients for the filter of the access log; identity data only. */
  patients(): AccessLogPatientDto[] {
    return this.ctx.store.patients.all().map((p) => ({ id: p.id, patientNumber: p.patientNumber, displayName: patientDisplayName(p) }));
  }
}
