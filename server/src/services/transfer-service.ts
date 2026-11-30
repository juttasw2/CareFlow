import {
  DomainError, Role, type Id, type Transfer, type TransferStatus, type TransferSummary, type Urgency, type User, type VitalSign,
} from "../model/domain";
import type { AccessControlService } from "./access-control";
import type { AuditService } from "./audit-service";
import { HOUR, type ServiceContext } from "./context";
import type { DeviceService } from "./device-service";
import type { NotificationService } from "./notification-service";

export interface TransferRequest {
  patientId: Id;
  toDepartmentId: Id;
  reason: string;
  urgency: Urgency;
}

/** Allowed state transitions of a transfer (C3-F2 status sequence). */
const NEXT: Record<TransferStatus, TransferStatus[]> = {
  requested: ["accepted", "rejected", "cancelled"],
  accepted: ["in-transit", "cancelled"],
  "in-transit": ["completed"],
  completed: [],
  rejected: [],
  cancelled: [],
};

/** C3-F2 Transfer patient between departments and C3-F4 Generate transfer summary. */
export class TransferService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly access: AccessControlService,
    private readonly devices: DeviceService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private requireClinical(user: User) {
    if (user.role !== Role.Physician && user.role !== Role.Nurse) throw new DomainError(403, "Only clinical staff can handle transfers.");
  }

  private load(id: Id): Transfer {
    const t = this.ctx.db.transfers.get(id);
    if (!t) throw new DomainError(404, "Transfer not found.");
    return t;
  }

  private move(t: Transfer, to: TransferStatus, user: User, extra: Partial<Transfer> = {}): Transfer {
    if (!NEXT[t.status].includes(to)) throw new DomainError(409, `A ${t.status} transfer cannot become ${to}.`);
    const at = this.ctx.now().toISOString();
    return this.ctx.db.transfers.update({ ...t, ...extra, status: to, history: [...t.history, { status: to, at, by: user.id }] });
  }

  /** Step 1: the treating (source) team requests the transfer. */
  request(user: User, req: TransferRequest): Transfer {
    this.requireClinical(user);
    const c = this.access.openCases(req.patientId).find((x) => x.type === "inpatient");
    if (!c) throw new DomainError(422, "The patient has no open inpatient case.");
    if (!user.departmentIds.includes(c.departmentId)) throw new DomainError(403, "Only the treating team can request a transfer.");
    if (!this.ctx.db.departments.get(req.toDepartmentId)) throw new DomainError(404, "Target department not found.");
    if (req.toDepartmentId === c.departmentId) throw new DomainError(422, "Target department equals the current department.");
    if (!req.reason?.trim()) throw new DomainError(422, "A reason is required.");
    if (this.ctx.db.transfers.find((t) => t.caseId === c.id && ["requested", "accepted", "in-transit"].includes(t.status)).length) {
      throw new DomainError(409, "There is already an open transfer for this patient.");
    }
    const now = this.ctx.now().toISOString();
    const t = this.ctx.db.transfers.insert({
      id: this.ctx.newId(), caseId: c.id, patientId: c.patientId, fromDepartmentId: c.departmentId,
      toDepartmentId: req.toDepartmentId, reason: req.reason.trim(), urgency: req.urgency ?? "urgent",
      status: "requested", requestedBy: user.id, requestedAt: now, history: [{ status: "requested", at: now, by: user.id }],
    });
    const patient = this.ctx.db.patients.get(c.patientId)!;
    const from = this.ctx.db.departments.get(c.departmentId)!.name;
    this.notifications.notifyDepartment(req.toDepartmentId, [Role.Nurse, Role.Physician], "Transfer request",
      `${patient.name} from ${from} (${t.urgency}): ${t.reason}`);
    this.audit.log(user, "write", "transfer-request", c.patientId);
    return t;
  }

  list(user: User): (Transfer & { patientName: string; from: string; to: string })[] {
    return this.ctx.db.transfers
      .find((t) => user.role === Role.Admin || user.departmentIds.includes(t.fromDepartmentId) || user.departmentIds.includes(t.toDepartmentId))
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .map((t) => ({
        ...t,
        patientName: this.ctx.db.patients.get(t.patientId)!.name,
        from: this.ctx.db.departments.get(t.fromDepartmentId)!.name,
        to: this.ctx.db.departments.get(t.toDepartmentId)!.name,
      }));
  }

  private requireTarget(user: User, t: Transfer) {
    this.requireClinical(user);
    if (!user.departmentIds.includes(t.toDepartmentId)) throw new DomainError(403, "Only the receiving department can do this.");
  }

  private requireSource(user: User, t: Transfer) {
    this.requireClinical(user);
    if (!user.departmentIds.includes(t.fromDepartmentId)) throw new DomainError(403, "Only the sending department can do this.");
  }

  /** Step 2+3: the receiving ward accepts with a free bed; the bed is reserved. Blocked while mandatory summary data is missing. */
  accept(user: User, id: Id, bedId: Id): Transfer {
    const t = this.load(id);
    this.requireTarget(user, t);
    const bed = this.ctx.db.beds.get(bedId);
    const ward = bed ? this.ctx.db.wards.get(bed.wardId) : undefined;
    if (!bed || ward?.departmentId !== t.toDepartmentId) throw new DomainError(422, "Choose a bed in the receiving department.");
    if (bed.status !== "free") throw new DomainError(409, "This bed is not free.");
    const summary = this.summary(user, id, false);
    if (summary.missingMandatoryFields.length) {
      throw new DomainError(422, "Mandatory hand-over data is missing.", { missing: summary.missingMandatoryFields });
    }
    const updated = this.move(t, "accepted", user, { targetBedId: bedId });
    this.ctx.db.beds.update({ ...bed, status: "reserved", caseId: t.caseId });
    this.notifications.notifyDepartment(t.fromDepartmentId, [Role.Nurse], "Transfer accepted",
      `${this.ctx.db.patients.get(t.patientId)!.name}: bed ${bed.number} is reserved.`);
    this.audit.log(user, "write", "transfer-accept", t.patientId);
    return updated;
  }

  reject(user: User, id: Id, reason: string): Transfer {
    const t = this.load(id);
    this.requireTarget(user, t);
    if (!reason?.trim()) throw new DomainError(422, "A reason is required.");
    const updated = this.move(t, "rejected", user, { rejectionReason: reason.trim() });
    this.notifications.notify(t.requestedBy, "Transfer rejected", reason.trim());
    return updated;
  }

  /** Step 4: the patient leaves; paired devices are unpaired so no data goes to the old bed. */
  depart(user: User, id: Id): Transfer & { unpairedDevices: string[] } {
    const t = this.load(id);
    this.requireSource(user, t);
    const updated = this.move(t, "in-transit", user);
    const unpairedDevices = this.devices.unpairAllForPatient(t.patientId, user);
    return { ...updated, unpairedDevices };
  }

  /** Step 5: the receiving nurse confirms arrival; responsibility and record access move to the target team. */
  arrive(user: User, id: Id): Transfer {
    const t = this.load(id);
    this.requireTarget(user, t);
    const c = this.ctx.db.cases.get(t.caseId)!;
    const updated = this.move(t, "completed", user, { completedAt: this.ctx.now().toISOString() });
    if (c.bedId) {
      const oldBed = this.ctx.db.beds.get(c.bedId);
      if (oldBed) this.ctx.db.beds.update({ ...oldBed, status: "free", caseId: undefined });
    }
    const newBed = this.ctx.db.beds.get(t.targetBedId!)!;
    this.ctx.db.beds.update({ ...newBed, status: "occupied", caseId: c.id });
    const physician = this.ctx.db.users.find((u) => u.role === Role.Physician && u.departmentIds.includes(t.toDepartmentId))[0];
    this.ctx.db.cases.update({ ...c, departmentId: t.toDepartmentId, bedId: newBed.id, responsiblePhysicianId: physician?.id ?? c.responsiblePhysicianId });
    this.notifications.notify(t.requestedBy, "Transfer completed", `${this.ctx.db.patients.get(t.patientId)!.name} arrived.`);
    this.audit.log(user, "write", "transfer-arrival", t.patientId);
    return updated;
  }

  cancel(user: User, id: Id): Transfer {
    const t = this.load(id);
    this.requireSource(user, t);
    const updated = this.move(t, "cancelled", user);
    if (t.targetBedId) {
      const bed = this.ctx.db.beds.get(t.targetBedId);
      if (bed && bed.status === "reserved") this.ctx.db.beds.update({ ...bed, status: "free", caseId: undefined });
    }
    return updated;
  }

  /** C3-F4 Structured hand-over document. */
  summary(user: User, id: Id, logAccess = true): TransferSummary {
    const t = this.load(id);
    this.requireClinical(user);
    if (!user.departmentIds.includes(t.fromDepartmentId) && !user.departmentIds.includes(t.toDepartmentId)) {
      throw new DomainError(403, "Only the sending and receiving departments can read the summary.");
    }
    const patient = this.ctx.db.patients.get(t.patientId)!;
    const c = this.ctx.db.cases.get(t.caseId)!;
    const since = new Date(this.ctx.now().getTime() - 6 * HOUR).toISOString();
    const obs = this.ctx.db.observations.find((o) => o.patientId === t.patientId && o.timestamp >= since && !o.artefact);
    const latest = new Map<VitalSign, (typeof obs)[number]>();
    for (const o of obs) if (!latest.has(o.vitalSign) || latest.get(o.vitalSign)!.timestamp < o.timestamp) latest.set(o.vitalSign, o);
    const responsible = c.responsiblePhysicianId ? this.ctx.db.users.get(c.responsiblePhysicianId)?.displayName ?? null : null;
    const missing: string[] = [];
    if (!patient.mainDiagnosis) missing.push("mainDiagnosis");
    if (!responsible) missing.push("responsiblePhysician");
    if (logAccess) this.audit.log(user, "read", "transfer-summary", t.patientId);
    return {
      transferId: t.id,
      patientName: patient.name,
      mainDiagnosis: patient.mainDiagnosis ?? null,
      activeMedication: patient.activeMedication,
      allergies: patient.allergies,
      openOrders: this.ctx.db.orders.find((o) => o.patientId === t.patientId && o.status === "open").map((o) => o.description),
      lastVitalSigns: [...latest.values()].map((o) => ({ vitalSign: o.vitalSign, value: o.value, unit: o.unit, timestamp: o.timestamp })),
      isolation: c.isolation ?? null,
      responsiblePhysician: responsible,
      missingMandatoryFields: missing,
      generatedAt: this.ctx.now().toISOString(),
    };
  }
}
