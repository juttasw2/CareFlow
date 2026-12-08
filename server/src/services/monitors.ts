import { createHash, randomBytes } from "node:crypto";
import type { FreeMonitorDto, MonitorDto, RegisteredMonitorDto, RejectedReadingDto } from "../../../shared/types";
import { DomainError, type Actor, type Monitor } from "../model";
import type { ServiceContext } from "./context";

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function newApiKey(): string {
  return `cfk_${randomBytes(24).toString("base64url")}`;
}

/** C1-F1 Register monitor: serial number, type, API key; deactivation for repair or decommissioning. */
export class MonitorService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Registers a monitor and returns its API key once. Only a hash of the key is stored. */
  register(actor: Actor | null, serialNumberRaw: string, typeRaw: string, apiKey: string = newApiKey()): RegisteredMonitorDto {
    const serialNumber = serialNumberRaw.trim().toUpperCase();
    const type = typeRaw.trim();
    if (!/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(serialNumber)) throw new DomainError(422, "Serial number: 2 to 32 letters, digits or dashes.");
    if (!type) throw new DomainError(422, "Enter the monitor type.");
    if (this.ctx.store.monitors.bySerial(serialNumber)) throw new DomainError(409, "A monitor with this serial number is already registered.");
    const m: Monitor = {
      id: this.ctx.newId(), serialNumber, type, apiKeyHash: hashApiKey(apiKey), active: true,
      registeredAt: this.ctx.clock.now().toISOString(), registeredBy: actor?.id ?? null,
    };
    this.ctx.store.monitors.insert(m);
    this.ctx.events.emit("changed", ["monitors"]);
    return { ...this.dto(m), apiKey };
  }

  setActive(id: string, active: boolean): MonitorDto {
    const m = this.ctx.store.monitors.byId(id);
    if (!m) throw new DomainError(404, "Monitor not found.");
    if (!active && this.ctx.store.assignments.activeForMonitor(id)) {
      throw new DomainError(409, "This monitor is assigned to a patient. Remove it from the bed before deactivating it.");
    }
    this.ctx.store.monitors.setActive(id, active);
    this.ctx.events.emit("changed", ["monitors"]);
    return this.dto({ ...m, active });
  }

  list(): MonitorDto[] {
    return this.ctx.store.monitors.all().map((m) => this.dto(m));
  }

  /** Active monitors without an assignment, offered when admitting a patient (C1-F2). */
  free(): FreeMonitorDto[] {
    return this.ctx.store.monitors.all()
      .filter((m) => m.active && !this.ctx.store.assignments.activeForMonitor(m.id))
      .map((m) => ({ id: m.id, serialNumber: m.serialNumber, type: m.type }));
  }

  rejected(limit = 50): RejectedReadingDto[] {
    const serials = new Map(this.ctx.store.monitors.all().map((m) => [m.id, m.serialNumber]));
    return this.ctx.store.rejected.recent(limit).map((r) => ({
      id: String(r.id), receivedAt: r.receivedAt, serialNumber: r.monitorId ? serials.get(r.monitorId) ?? null : null, reason: r.reason, detail: r.detail,
    }));
  }

  /** Bed of the admission a monitor is assigned to. Administrators see this, but no vital signs (C4-F2). */
  dto(m: Monitor): MonitorDto {
    const a = this.ctx.store.assignments.activeForMonitor(m.id);
    const adm = a ? this.ctx.store.admissions.byId(a.admissionId) : undefined;
    return {
      id: m.id, serialNumber: m.serialNumber, type: m.type, active: m.active, registeredAt: m.registeredAt,
      assignedBed: adm?.bed ?? null, lastReadingAt: this.ctx.store.monitors.lastReadingAt(m.id),
    };
  }
}
