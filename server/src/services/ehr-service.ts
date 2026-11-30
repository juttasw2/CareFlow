import { DomainError, Role, type ClinicalNote, type Id, type Order, type RecordSection, type User } from "../model/domain";
import type { AccessControlService } from "./access-control";
import type { AuditService } from "./audit-service";
import type { ServiceContext } from "./context";
import type { MonitoringService } from "./monitoring-service";

const SECTIONS: RecordSection[] = ["general", "cardiology", "psychiatry", "lab"];

/** C3-F5 View and document the electronic health record. */
export class EhrService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly access: AccessControlService,
    private readonly audit: AuditService,
    private readonly monitoring: MonitoringService,
  ) {}

  /** Patient list for clinical staff: minimal data plus whether the user is in the treatment team. */
  listPatients(user: User) {
    if (user.role !== Role.Physician && user.role !== Role.Nurse && user.role !== Role.Admin) {
      throw new DomainError(403, "Your role has no patient list.");
    }
    return this.ctx.db.patients.all().map((p) => {
      const c = this.access.openCases(p.id)[0];
      const bed = c?.bedId ? this.ctx.db.beds.get(c.bedId) : undefined;
      return {
        id: p.id, name: p.name, dateOfBirth: p.dateOfBirth,
        caseId: c?.id, caseType: c?.type,
        department: c ? this.ctx.db.departments.get(c.departmentId)?.name : undefined,
        departmentId: c?.departmentId,
        bed: bed?.number,
        inTeam: this.access.isInTreatmentTeam(user, p.id),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Full record; every read is audited with the basis of access (C4-F5). */
  getRecord(user: User, patientId: Id) {
    const basis = this.access.requireRecordAccess(user, patientId);
    const patient = this.ctx.db.patients.get(patientId)!;
    const cases = this.ctx.db.cases.find((c) => c.patientId === patientId).map((c) => ({
      ...c,
      department: this.ctx.db.departments.get(c.departmentId)?.name,
      responsiblePhysician: c.responsiblePhysicianId ? this.ctx.db.users.get(c.responsiblePhysicianId)?.displayName : undefined,
      bed: c.bedId ? this.ctx.db.beds.get(c.bedId)?.number : undefined,
    }));
    const notes = this.ctx.db.notes.find((n) => n.patientId === patientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const { visible, hiddenSections } = this.access.filterNotes(user, patientId, notes);
    this.audit.log(user, "read", `patient-record (${basis})`, patientId);
    return {
      accessBasis: basis,
      patient,
      cases,
      notes: visible.map((n) => ({ ...n, author: this.ctx.db.users.get(n.authorId)?.displayName })),
      hiddenSections,
      orders: this.ctx.db.orders.find((o) => o.patientId === patientId),
      thresholds: this.monitoring.thresholdsFor(patientId),
      observations: this.monitoring.observations(patientId, 6).filter((o) => !o.artefact).slice(-120),
      alarms: this.ctx.db.alarms.find((a) => a.patientId === patientId).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt)).slice(0, 20),
    };
  }

  addNote(user: User, patientId: Id, section: RecordSection, text: string): ClinicalNote {
    if (user.role !== Role.Physician && user.role !== Role.Nurse) throw new DomainError(403, "Only clinical staff can document.");
    const basis = this.access.requireRecordAccess(user, patientId);
    if (basis === "transfer-target") throw new DomainError(403, "Document after the transfer is completed.");
    if (!SECTIONS.includes(section)) throw new DomainError(422, "Unknown record section.");
    if (!text?.trim() || text.length > 5000) throw new DomainError(422, "Note text must be 1-5000 characters.");
    const note = this.ctx.db.notes.insert({
      id: this.ctx.newId(), patientId, authorId: user.id, section, text: text.trim(), createdAt: this.ctx.now().toISOString(),
    });
    this.audit.log(user, "write", `note:${section}`, patientId);
    return note;
  }

  addOrder(user: User, patientId: Id, description: string): Order {
    if (user.role !== Role.Physician) throw new DomainError(403, "Only physicians can create orders.");
    this.access.requireRecordAccess(user, patientId);
    if (!description?.trim()) throw new DomainError(422, "Order description is required.");
    const order = this.ctx.db.orders.insert({
      id: this.ctx.newId(), patientId, description: description.trim(), status: "open", createdAt: this.ctx.now().toISOString(),
    });
    this.audit.log(user, "write", "order", patientId);
    return order;
  }
}
