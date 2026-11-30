import { DomainError, Role, type Consent, type ConsentType, type RecordSection, type User } from "../model/domain";
import type { AuditService } from "./audit-service";
import type { ServiceContext } from "./context";

export interface ConsentChange {
  type: ConsentType;
  granted: boolean;
  section?: RecordSection;
}

const CONSENT_TYPES: ConsentType[] = ["share-with-gp", "epr-upload", "research", "restrict-section"];

/** Patient portal functions of category C4: C4-F3 consent, C4-F6 export, own access log. */
export class PortalService {
  constructor(private readonly ctx: ServiceContext, private readonly audit: AuditService) {}

  private requirePatient(user: User): string {
    if (user.role !== Role.Patient || !user.patientId) throw new DomainError(403, "Only patients can use the portal functions.");
    return user.patientId;
  }

  /** Current consents (latest version per type and section) plus the full history. */
  consents(user: User): { current: Consent[]; history: Consent[] } {
    const patientId = this.requirePatient(user);
    const all = this.ctx.db.consents.find((c) => c.patientId === patientId).sort((a, b) => b.version - a.version);
    return { current: all.filter((c) => !c.validTo), history: all };
  }

  /** C4-F3: every change creates a new version; the previous version gets a validTo date. */
  changeConsent(user: User, change: ConsentChange): Consent {
    const patientId = this.requirePatient(user);
    if (!CONSENT_TYPES.includes(change.type)) throw new DomainError(422, "Unknown consent type.");
    if (change.type === "restrict-section" && !change.section) throw new DomainError(422, "Choose the record section to restrict.");
    const now = this.ctx.now().toISOString();
    const previous = this.ctx.db.consents.find((c) =>
      c.patientId === patientId && c.type === change.type && c.section === change.section && !c.validTo);
    for (const p of previous) this.ctx.db.consents.update({ ...p, validTo: now });
    const version = this.ctx.db.consents.find((c) => c.patientId === patientId).length + 1;
    const consent = this.ctx.db.consents.insert({
      id: this.ctx.newId(), patientId, type: change.type, granted: change.granted, section: change.section,
      validFrom: now, changedBy: user.id, version,
    });
    this.audit.log(user, "consent-change", `consent:${change.type}${change.section ? ":" + change.section : ""}=${change.granted}`, patientId);
    return consent;
  }

  /** Who accessed my record (C4-F5, patient view). */
  accessLog(user: User) {
    const patientId = this.requirePatient(user);
    return this.audit.query({ patientId }).filter((e) => e.userId !== user.id).map((e) => ({
      timestamp: e.timestamp,
      who: this.ctx.db.users.get(e.userId)?.displayName ?? "Unknown",
      role: e.role,
      action: e.action,
      dataItem: e.dataItem,
      justification: e.justification,
    }));
  }

  /** C4-F6 Machine-readable export of all personal data. */
  export(user: User) {
    const patientId = this.requirePatient(user);
    const db = this.ctx.db;
    this.audit.log(user, "export", "full-export", patientId);
    return {
      exportedAt: this.ctx.now().toISOString(),
      format: "CareFlow export v1 (FHIR-like JSON)",
      patient: db.patients.get(patientId),
      cases: db.cases.find((c) => c.patientId === patientId),
      notes: db.notes.find((n) => n.patientId === patientId),
      orders: db.orders.find((o) => o.patientId === patientId),
      appointments: db.appointments.find((a) => a.patientId === patientId),
      operations: db.operations.find((o) => o.patientId === patientId),
      observations: db.observations.find((o) => o.patientId === patientId),
      alarms: db.alarms.find((a) => a.patientId === patientId),
      transfers: db.transfers.find((t) => t.patientId === patientId),
      consents: db.consents.find((c) => c.patientId === patientId),
      accessLog: this.audit.query({ patientId }),
    };
  }
}
