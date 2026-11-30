import { DomainError, Role, type Case, type ClinicalNote, type Id, type RecordSection, type User } from "../model/domain";
import type { AuditService } from "./audit-service";
import { HOUR, type ServiceContext } from "./context";

export type AccessBasis = "self" | "treatment-team" | "transfer-target" | "break-the-glass";

/**
 * C4-F2 Role-based access control, C4-F3 consent restrictions and C4-F4 break-the-glass.
 * Need-to-know rule: staff may open a record only if they belong to the department of
 * one of the patient's open cases (treatment team), or of an accepted incoming transfer.
 */
export class AccessControlService {
  static readonly EMERGENCY_HOURS = 24;

  constructor(private readonly ctx: ServiceContext, private readonly audit: AuditService) {}

  openCases(patientId: Id): Case[] {
    return this.ctx.db.cases.find((c) => c.patientId === patientId && !c.dischargeDate);
  }

  isInTreatmentTeam(user: User, patientId: Id): boolean {
    return this.openCases(patientId).some((c) => user.departmentIds.includes(c.departmentId));
  }

  private isTransferTarget(user: User, patientId: Id): boolean {
    return this.ctx.db.transfers
      .find((t) => t.patientId === patientId && (t.status === "accepted" || t.status === "in-transit"))
      .some((t) => user.departmentIds.includes(t.toDepartmentId));
  }

  private activeEmergencyAccess(user: User, patientId: Id): boolean {
    const now = this.ctx.now().toISOString();
    return this.ctx.db.emergencyAccess.find((e) => e.userId === user.id && e.patientId === patientId && e.expiresAt > now).length > 0;
  }

  /** Returns the basis on which the user may read the patient's record, or null. */
  accessBasis(user: User, patientId: Id): AccessBasis | null {
    if (user.role === Role.Patient) return user.patientId === patientId ? "self" : null;
    if (user.role !== Role.Physician && user.role !== Role.Nurse) return null;
    if (this.isInTreatmentTeam(user, patientId)) return "treatment-team";
    if (this.isTransferTarget(user, patientId)) return "transfer-target";
    if (this.activeEmergencyAccess(user, patientId)) return "break-the-glass";
    return null;
  }

  /** Throws 403 when the user has no access; clinical staff get a hint that break-the-glass is possible. */
  requireRecordAccess(user: User, patientId: Id): AccessBasis {
    if (!this.ctx.db.patients.get(patientId)) throw new DomainError(404, "Patient not found");
    const basis = this.accessBasis(user, patientId);
    if (basis) return basis;
    const clinical = user.role === Role.Physician || user.role === Role.Nurse;
    throw new DomainError(403, "You are not in this patient's treatment team.", {
      code: clinical ? "BREAK_THE_GLASS_AVAILABLE" : "FORBIDDEN",
    });
  }

  /** C4-F4: grants 24 h emergency access after a mandatory justification and notifies DPO and responsible physician. */
  breakTheGlass(user: User, patientId: Id, reason: string, notify: (userId: Id, title: string, body: string) => void) {
    if (user.role !== Role.Physician && user.role !== Role.Nurse) throw new DomainError(403, "Only clinical staff can use emergency access.");
    if (!this.ctx.db.patients.get(patientId)) throw new DomainError(404, "Patient not found");
    if (!reason || reason.trim().length < 10) throw new DomainError(422, "A justification of at least 10 characters is required.");
    const now = this.ctx.now();
    const grant = this.ctx.db.emergencyAccess.insert({
      id: this.ctx.newId(), userId: user.id, patientId, reason: reason.trim(),
      grantedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + AccessControlService.EMERGENCY_HOURS * HOUR).toISOString(),
    });
    this.audit.log(user, "break-the-glass", "patient-record", patientId, reason.trim());
    const patient = this.ctx.db.patients.get(patientId)!;
    const recipients = new Set<Id>(this.ctx.db.users.find((u) => u.role === Role.Dpo).map((u) => u.id));
    for (const c of this.openCases(patientId)) if (c.responsiblePhysicianId) recipients.add(c.responsiblePhysicianId);
    for (const id of recipients) {
      notify(id, "Emergency access used", `${user.displayName} opened the record of ${patient.name}: ${reason.trim()}`);
    }
    return grant;
  }

  /** Sections the patient restricted via consent (C4-F3). */
  restrictedSections(patientId: Id): RecordSection[] {
    return this.ctx.db.consents
      .find((c) => c.patientId === patientId && c.type === "restrict-section" && c.granted && !c.validTo && !!c.section)
      .map((c) => c.section!);
  }

  /** Restricted sections stay visible only to the patient and the responsible physician - even after break-the-glass. */
  filterNotes(user: User, patientId: Id, notes: ClinicalNote[]): { visible: ClinicalNote[]; hiddenSections: RecordSection[] } {
    const restricted = this.restrictedSections(patientId);
    if (restricted.length === 0 || user.patientId === patientId) return { visible: notes, hiddenSections: [] };
    const responsible = this.openCases(patientId).some((c) => c.responsiblePhysicianId === user.id);
    if (responsible) return { visible: notes, hiddenSections: [] };
    return {
      visible: notes.filter((n) => !restricted.includes(n.section)),
      hiddenSections: restricted,
    };
  }
}
