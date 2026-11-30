import { createHash } from "node:crypto";
import type { AuditAction, AuditLogEntry, Id, User } from "../model/domain";
import { HOUR, type ServiceContext } from "./context";

const GENESIS = "0".repeat(64);

export interface AuditQuery {
  userId?: Id;
  patientId?: Id;
  action?: AuditAction;
}

/**
 * C4-F5 Audit log and compliance reports.
 * Every access to patient data is appended to a hash chain: each entry stores the
 * hash of its predecessor, so any later change breaks verification.
 */
export class AuditService {
  constructor(private readonly ctx: ServiceContext) {}

  log(user: Pick<User, "id" | "role">, action: AuditAction, dataItem: string, patientId?: Id, justification?: string): AuditLogEntry {
    const prevHash = this.ctx.db.audit.last()?.hash ?? GENESIS;
    const base = {
      seq: this.ctx.db.audit.all().length + 1,
      userId: user.id,
      role: user.role,
      patientId,
      dataItem,
      action,
      timestamp: this.ctx.now().toISOString(),
      justification,
      prevHash,
    };
    const entry: AuditLogEntry = { ...base, hash: AuditService.hashOf(base) };
    return this.ctx.db.audit.append(entry);
  }

  static hashOf(entry: Omit<AuditLogEntry, "hash">): string {
    const canonical = JSON.stringify([
      entry.seq, entry.userId, entry.role, entry.patientId ?? null, entry.dataItem,
      entry.action, entry.timestamp, entry.justification ?? null, entry.prevHash,
    ]);
    return createHash("sha256").update(canonical).digest("hex");
  }

  /** Recomputes the whole chain. Returns the first broken sequence number, if any. */
  verify(entries: readonly AuditLogEntry[] = this.ctx.db.audit.all()): { valid: boolean; entries: number; brokenAt?: number } {
    let prev = GENESIS;
    for (const e of entries) {
      const { hash, ...rest } = e;
      if (e.prevHash !== prev || AuditService.hashOf(rest) !== hash) {
        return { valid: false, entries: entries.length, brokenAt: e.seq };
      }
      prev = hash;
    }
    return { valid: true, entries: entries.length };
  }

  query(q: AuditQuery = {}): AuditLogEntry[] {
    return this.ctx.db.audit
      .all()
      .filter((e) => (!q.userId || e.userId === q.userId) && (!q.patientId || e.patientId === q.patientId) && (!q.action || e.action === q.action))
      .slice()
      .reverse();
  }

  /** Weekly report of unusual accesses: break-the-glass and bulk access (> 50 patient records per hour). */
  unusualAccessReport(sinceDays = 7): { breakTheGlass: AuditLogEntry[]; bulkAccess: { userId: Id; hourStart: string; records: number }[] } {
    const since = this.ctx.now().getTime() - sinceDays * 24 * HOUR;
    const recent = this.ctx.db.audit.all().filter((e) => new Date(e.timestamp).getTime() >= since);
    const breakTheGlass = recent.filter((e) => e.action === "break-the-glass");
    const buckets = new Map<string, Set<Id>>();
    for (const e of recent) {
      if (e.action !== "read" || !e.patientId) continue;
      const hour = new Date(e.timestamp);
      hour.setMinutes(0, 0, 0);
      const key = `${e.userId}|${hour.toISOString()}`;
      if (!buckets.has(key)) buckets.set(key, new Set());
      buckets.get(key)!.add(e.patientId);
    }
    const bulkAccess = [...buckets.entries()]
      .filter(([, patients]) => patients.size > 50)
      .map(([key, patients]) => {
        const [userId, hourStart] = key.split("|");
        return { userId, hourStart, records: patients.size };
      });
    return { breakTheGlass, bulkAccess };
  }
}
