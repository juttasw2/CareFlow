import {
  DomainError, Role, type Alarm, type AlarmPriority, type AlarmThreshold, type Id, type Observation,
  type User, type VitalSign,
} from "../model/domain";
import type { AuditService } from "./audit-service";
import type { ServiceContext } from "./context";
import type { DeviceService } from "./device-service";
import type { NotificationService } from "./notification-service";

/** Message sent by the ward device gateway (IEEE 11073 SDC / FHIR Observation, simplified). */
export interface DeviceMessage {
  serialNo: string;
  timestamp?: string;
  batteryPercent?: number;
  readings: { vitalSign: VitalSign; value: number; quality?: "ok" | "artefact" }[];
}

export const UNITS: Record<VitalSign, string> = { heartRate: "bpm", spo2: "%", systolicBp: "mmHg", temperature: "°C" };

/** Physiologically possible ranges; values outside are rejected as artefacts (C2-F3). */
export const PLAUSIBLE: Record<VitalSign, [number, number]> = {
  heartRate: [20, 300], spo2: [50, 100], systolicBp: [40, 300], temperature: [30, 45],
};

/** Ward-profile defaults used when no patient-specific threshold exists (C2-F4). */
export const DEFAULT_THRESHOLDS: Record<VitalSign, Omit<AlarmThreshold, "patientId" | "vitalSign">> = {
  heartRate: { min: 45, max: 130, delaySeconds: 30 },
  spo2: { min: 90, delaySeconds: 30 },
  systolicBp: { min: 90, max: 180, delaySeconds: 30 },
  temperature: { min: 35.5, max: 38.5, delaySeconds: 30 },
};

export const ESCALATE_TO_PHYSICIAN_S = 120;
export const ESCALATE_TO_WARD_LEAD_S = 300;

export interface IngestResult {
  stored: number;
  rejected: number;
  alarmsRaised: Alarm[];
}

/**
 * C2-F3 Capture vital signs, C2-F4 thresholds, C2-F5 raise and escalate alarms,
 * C2-F7 ward dashboard. See the sequence diagram in specs/design.md.
 */
export class MonitoringService {
  /** Start of an ongoing threshold violation per patient and vital sign. */
  private readonly violationSince = new Map<string, number>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly devices: DeviceService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  thresholdsFor(patientId: Id): AlarmThreshold[] {
    const custom = this.ctx.db.thresholds.find((t) => t.patientId === patientId);
    return (Object.keys(DEFAULT_THRESHOLDS) as VitalSign[]).map((v) => {
      const c = custom.find((t) => t.vitalSign === v);
      return c ? { patientId, vitalSign: v, min: c.min, max: c.max, delaySeconds: c.delaySeconds } : { patientId, vitalSign: v, ...DEFAULT_THRESHOLDS[v] };
    });
  }

  /** C2-F4 Configure patient-specific thresholds (physicians only). */
  setThreshold(user: User, t: AlarmThreshold): AlarmThreshold {
    if (user.role !== Role.Physician) throw new DomainError(403, "Only physicians can change alarm thresholds.");
    if (!this.ctx.db.patients.get(t.patientId)) throw new DomainError(404, "Patient not found.");
    if (!(t.vitalSign in DEFAULT_THRESHOLDS)) throw new DomainError(422, "Unknown vital sign.");
    if (t.min === undefined && t.max === undefined) throw new DomainError(422, "Set a minimum, a maximum or both.");
    if (t.min !== undefined && t.max !== undefined && t.min >= t.max) throw new DomainError(422, "Minimum must be lower than maximum.");
    if (!(t.delaySeconds >= 0 && t.delaySeconds <= 600)) throw new DomainError(422, "Delay must be between 0 and 600 seconds.");
    const id = `${t.patientId}:${t.vitalSign}`;
    const record = { id, ...t };
    if (this.ctx.db.thresholds.get(id)) this.ctx.db.thresholds.update(record);
    else this.ctx.db.thresholds.insert(record);
    this.audit.log(user, "write", `alarm-threshold:${t.vitalSign}`, t.patientId);
    return t;
  }

  /** C2-F3 Receive data from the device gateway, validate, store and evaluate thresholds. */
  ingest(msg: DeviceMessage): IngestResult {
    const device = this.ctx.db.devices.find((d) => d.serialNo === msg.serialNo)[0];
    if (!device) throw new DomainError(404, `Unknown device ${msg.serialNo}`);
    const at = msg.timestamp ? new Date(msg.timestamp) : this.ctx.now();
    if (Number.isNaN(at.getTime())) throw new DomainError(422, "Invalid timestamp.");
    this.ctx.db.devices.update({
      ...device, lastSeen: this.ctx.now().toISOString(),
      batteryPercent: msg.batteryPercent ?? device.batteryPercent,
    });
    const pairing = this.devices.activePairing(device.id);
    const result: IngestResult = { stored: 0, rejected: 0, alarmsRaised: [] };
    if (!pairing) return { ...result, rejected: msg.readings.length }; // data of unpaired devices is not assigned to anyone

    for (const r of msg.readings ?? []) {
      const range = PLAUSIBLE[r.vitalSign];
      if (!range || typeof r.value !== "number" || !Number.isFinite(r.value)) { result.rejected++; continue; }
      const artefact = r.quality === "artefact" || r.value < range[0] || r.value > range[1];
      const obs: Observation = {
        id: this.ctx.newId(), patientId: pairing.patientId, deviceId: device.id, pairingId: pairing.id,
        vitalSign: r.vitalSign, value: r.value, unit: UNITS[r.vitalSign], timestamp: at.toISOString(), artefact,
      };
      this.ctx.db.observations.insert(obs);
      if (artefact) { result.rejected++; continue; }
      result.stored++;
      const alarm = this.evaluate(obs, at.getTime());
      if (alarm) result.alarmsRaised.push(alarm);
    }
    return result;
  }

  private evaluate(obs: Observation, atMs: number): Alarm | undefined {
    const t = this.thresholdsFor(obs.patientId).find((x) => x.vitalSign === obs.vitalSign)!;
    const key = `${obs.patientId}:${obs.vitalSign}`;
    const violated = (t.min !== undefined && obs.value < t.min) || (t.max !== undefined && obs.value > t.max);
    if (!violated) { this.violationSince.delete(key); return undefined; }
    if (!this.violationSince.has(key)) this.violationSince.set(key, atMs);
    const lasting = (atMs - this.violationSince.get(key)!) / 1000 >= t.delaySeconds;
    const alreadyOpen = this.ctx.db.alarms.find((a) => a.patientId === obs.patientId && a.vitalSign === obs.vitalSign && a.status !== "acknowledged").length > 0;
    if (!lasting || alreadyOpen) return undefined;
    return this.raise(obs, this.priorityOf(t, obs.value));
  }

  private priorityOf(t: AlarmThreshold, value: number): AlarmPriority {
    const limit = t.min !== undefined && value < t.min ? t.min : t.max!;
    const deviation = Math.abs(value - limit) / Math.abs(limit);
    return deviation >= 0.05 ? "high" : "medium";
  }

  private wardOf(patientId: Id): { wardId?: Id; departmentId?: Id } {
    const c = this.ctx.db.cases.find((x) => x.patientId === patientId && !x.dischargeDate && x.type === "inpatient")[0];
    const bed = c?.bedId ? this.ctx.db.beds.get(c.bedId) : undefined;
    return { wardId: bed?.wardId, departmentId: c?.departmentId };
  }

  private raise(obs: Observation, priority: AlarmPriority): Alarm {
    const { wardId, departmentId } = this.wardOf(obs.patientId);
    const alarm = this.ctx.db.alarms.insert({
      id: this.ctx.newId(), patientId: obs.patientId, wardId, vitalSign: obs.vitalSign, value: obs.value,
      priority, status: "open", raisedAt: this.ctx.now().toISOString(), escalationLevel: 0,
    });
    const patient = this.ctx.db.patients.get(obs.patientId)!;
    if (departmentId) {
      this.notifications.notifyDepartment(departmentId, [Role.Nurse], `ALARM ${priority.toUpperCase()}: ${patient.name}`,
        `${obs.vitalSign} = ${obs.value} ${obs.unit}`);
    }
    return alarm;
  }

  /**
   * Escalation (C2-F5): unacknowledged alarms go to the on-call physician after 120 s
   * and to the department lead (all physicians of the department) after 300 s.
   * Called periodically by the server and directly by tests with a controlled clock.
   */
  escalate(): Alarm[] {
    const now = this.ctx.now().getTime();
    const changed: Alarm[] = [];
    for (const a of this.ctx.db.alarms.find((x) => x.status !== "acknowledged")) {
      const age = (now - new Date(a.raisedAt).getTime()) / 1000;
      const patient = this.ctx.db.patients.get(a.patientId)!;
      const c = this.ctx.db.cases.find((x) => x.patientId === a.patientId && !x.dischargeDate)[0];
      if (a.escalationLevel === 0 && age >= ESCALATE_TO_PHYSICIAN_S) {
        const onCall = c?.responsiblePhysicianId ?? this.ctx.db.users.find((u) => u.role === Role.Physician && !!c && u.departmentIds.includes(c.departmentId))[0]?.id;
        if (onCall) this.notifications.notify(onCall, `ESCALATED ALARM: ${patient.name}`, `${a.vitalSign} = ${a.value}, not acknowledged for 2 minutes.`);
        changed.push(this.ctx.db.alarms.update({ ...a, status: "escalated", escalationLevel: 1, escalatedAt: new Date(now).toISOString() }));
      } else if (a.escalationLevel === 1 && age >= ESCALATE_TO_WARD_LEAD_S) {
        if (c) this.notifications.notifyDepartment(c.departmentId, [Role.Physician], `ESCALATED ALARM (level 2): ${patient.name}`, `${a.vitalSign} = ${a.value}, not acknowledged for 5 minutes.`);
        changed.push(this.ctx.db.alarms.update({ ...a, escalationLevel: 2, escalatedAt: new Date(now).toISOString() }));
      }
    }
    return changed;
  }

  acknowledge(user: User, alarmId: Id): Alarm {
    if (user.role !== Role.Nurse && user.role !== Role.Physician) throw new DomainError(403, "Only clinical staff can acknowledge alarms.");
    const a = this.ctx.db.alarms.get(alarmId);
    if (!a) throw new DomainError(404, "Alarm not found.");
    if (a.status === "acknowledged") throw new DomainError(409, "Alarm was already acknowledged.");
    const done = this.ctx.db.alarms.update({ ...a, status: "acknowledged", acknowledgedAt: this.ctx.now().toISOString(), acknowledgedBy: user.id });
    this.audit.log(user, "write", "alarm-acknowledge", a.patientId);
    return done;
  }

  observations(patientId: Id, sinceHours = 24): Observation[] {
    const since = new Date(this.ctx.now().getTime() - sinceHours * 3_600_000).toISOString();
    return this.ctx.db.observations
      .find((o) => o.patientId === patientId && o.timestamp >= since)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  openAlarms(wardId?: Id): Alarm[] {
    return this.ctx.db.alarms
      .find((a) => a.status !== "acknowledged" && (!wardId || a.wardId === wardId))
      .sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
  }

  /** C2-F7 Ward dashboard: latest vitals, 24 h trend (sampled) and open alarms for every occupied bed. */
  dashboard(wardId: Id) {
    const ward = this.ctx.db.wards.get(wardId);
    if (!ward) throw new DomainError(404, "Ward not found.");
    const beds = this.ctx.db.beds.find((b) => b.wardId === wardId && !!b.caseId)
      .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    const alarms = this.openAlarms(wardId);
    return {
      ward,
      generatedAt: this.ctx.now().toISOString(),
      patients: beds.map((bed) => {
        const c = this.ctx.db.cases.get(bed.caseId!)!;
        const patient = this.ctx.db.patients.get(c.patientId)!;
        const obs = this.observations(patient.id).filter((o) => !o.artefact);
        const latest: Partial<Record<VitalSign, { value: number; unit: string; timestamp: string }>> = {};
        const trend: Partial<Record<VitalSign, number[]>> = {};
        for (const o of obs) {
          latest[o.vitalSign] = { value: o.value, unit: o.unit, timestamp: o.timestamp };
          (trend[o.vitalSign] ??= []).push(o.value);
        }
        for (const v of Object.keys(trend) as VitalSign[]) trend[v] = sample(trend[v]!, 60);
        return {
          bed: bed.number, patientId: patient.id, patientName: patient.name,
          thresholds: this.thresholdsFor(patient.id), latest, trend,
          alarms: alarms.filter((a) => a.patientId === patient.id),
          devices: this.ctx.db.pairings.find((p) => p.patientId === patient.id && !p.end)
            .map((p) => this.ctx.db.devices.get(p.deviceId)!).map((d) => ({ id: d.id, serialNo: d.serialNo, type: d.type, batteryPercent: d.batteryPercent })),
        };
      }),
      alarms,
    };
  }
}

function sample(values: number[], max: number): number[] {
  if (values.length <= max) return values;
  const step = values.length / max;
  return Array.from({ length: max }, (_, i) => values[Math.floor(i * step)]);
}
