import type { NoteDto } from "../../../shared/types";
import { DomainError, type Actor, type Admission, type Note, type Patient } from "../model";
import type { ServiceContext } from "./context";
import { noteDto } from "./dto";
import type { ScoringService } from "./scoring";

export interface AdmitInput {
  bed?: unknown;
  patientNumber?: unknown;
  familyName?: unknown;
  givenName?: unknown;
  dateOfBirth?: unknown;
  pregnant?: unknown;
  monitorId?: unknown;
  consciousness?: unknown;
  supplementalOxygen?: unknown;
}

const MAX_NOTE = 1000;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** C1-F2 Admit patient and assign monitor; discharge; change monitor; clinical notes. */
export class AdmissionService {
  constructor(private readonly ctx: ServiceContext, private readonly scoring: ScoringService) {}

  admit(actor: Actor, input: AdmitInput): Admission {
    const ward = this.ctx.ward();
    const store = this.ctx.store;
    const now = this.ctx.clock.now();
    const bed = Number(input.bed);
    if (!Number.isInteger(bed) || bed < 1 || bed > ward.beds) throw new DomainError(422, `Choose a bed from 1 to ${ward.beds}.`);
    if (store.admissions.activeInBed(ward.id, bed)) throw new DomainError(409, `Bed ${bed} is occupied.`);
    const patientNumber = text(input.patientNumber);
    if (!/^\d{4,12}$/.test(patientNumber)) throw new DomainError(422, "The patient number has 4 to 12 digits.");
    const familyName = text(input.familyName);
    const givenName = text(input.givenName);
    if (!familyName || !givenName || familyName.length > 60 || givenName.length > 60) throw new DomainError(422, "Enter the family name and the given name.");
    const dateOfBirth = text(input.dateOfBirth);
    const dob = /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) ? new Date(`${dateOfBirth}T00:00:00Z`) : null;
    if (!dob || Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== dateOfBirth || dob > now || now.getUTCFullYear() - dob.getUTCFullYear() > 120) {
      throw new DomainError(422, "Enter a valid date of birth.");
    }
    if (typeof input.pregnant !== "boolean") throw new DomainError(422, "Say whether the patient is pregnant.");
    const monitorId = text(input.monitorId);
    const monitor = monitorId ? store.monitors.byId(monitorId) : undefined;
    if (!monitor) throw new DomainError(422, "Choose a free monitor for the bed.");
    if (!monitor.active) throw new DomainError(409, `Monitor ${monitor.serialNumber} is deactivated.`);
    if (store.assignments.activeForMonitor(monitor.id)) throw new DomainError(409, `Monitor ${monitor.serialNumber} is already assigned to another bed.`);
    const withObservation = input.consciousness !== undefined || input.supplementalOxygen !== undefined;

    const admission = store.tx(() => {
      let patient = store.patients.byNumber(patientNumber);
      if (patient) {
        if (patient.familyName.toLowerCase() !== familyName.toLowerCase() || patient.dateOfBirth !== dateOfBirth) {
          throw new DomainError(409, `Patient number ${patientNumber} belongs to another patient. Check the number.`);
        }
        if (store.admissions.activeForPatient(patient.id)) throw new DomainError(409, "This patient is already admitted.");
        patient = { ...patient, givenName, pregnant: input.pregnant as boolean };
        store.patients.update(patient);
      } else {
        patient = { id: this.ctx.newId(), patientNumber, familyName, givenName, dateOfBirth, pregnant: input.pregnant as boolean } satisfies Patient;
        store.patients.insert(patient);
      }
      const adm: Admission = {
        id: this.ctx.newId(), patientId: patient.id, wardId: ward.id, bed, admittedAt: now.toISOString(), admittedBy: actor.id,
        dischargedAt: null, dischargedBy: null, alarmSuppressedLevel: 0,
      };
      store.admissions.insert(adm);
      store.assignments.insert({ id: this.ctx.newId(), monitorId: monitor.id, admissionId: adm.id, assignedAt: now.toISOString(), endedAt: null });
      if (withObservation) this.scoring.recordObservation(actor, adm.id, input.consciousness, input.supplementalOxygen);
      return adm;
    });
    this.ctx.events.emit("changed", ["ward", "monitors", "handover"]);
    return admission;
  }

  /**
   * Ends the admission and the monitor assignment; an open alarm is closed with a note. An alarm nobody
   * acknowledged stays unacknowledged, so the ward report (C3-F4) does not count a made-up response time.
   */
  discharge(actor: Actor, admissionId: string): void {
    const store = this.ctx.store;
    const adm = this.active(admissionId);
    const now = this.ctx.clock.now().toISOString();
    store.tx(() => {
      const open = store.alarms.openFor(adm.id);
      if (open) {
        store.alarms.update({
          ...open, state: "closed",
          closedAt: now, closedBy: actor.id, closingNote: "Closed automatically at discharge.",
        });
      }
      const a = store.assignments.activeForAdmission(adm.id);
      if (a) store.assignments.end(a.id, now);
      store.admissions.discharge(adm.id, now, actor.id);
    });
    this.ctx.events.emit("changed", ["ward", "alarms", "monitors", "handover", `admission:${adm.id}`]);
  }

  /** Assigns another free monitor, or removes the monitor (monitorId null). */
  changeMonitor(admissionId: string, monitorId: string | null): void {
    const store = this.ctx.store;
    const adm = this.active(admissionId);
    const now = this.ctx.clock.now().toISOString();
    const monitor = monitorId ? store.monitors.byId(monitorId) : null;
    if (monitorId && !monitor) throw new DomainError(404, "Monitor not found.");
    if (monitor && !monitor.active) throw new DomainError(409, `Monitor ${monitor.serialNumber} is deactivated.`);
    const current = store.assignments.activeForAdmission(adm.id);
    if (monitor && current?.monitorId === monitor.id) return;
    if (monitor && store.assignments.activeForMonitor(monitor.id)) throw new DomainError(409, `Monitor ${monitor.serialNumber} is already assigned to another bed.`);
    store.tx(() => {
      if (current) store.assignments.end(current.id, now);
      if (monitor) store.assignments.insert({ id: this.ctx.newId(), monitorId: monitor.id, admissionId: adm.id, assignedAt: now, endedAt: null });
    });
    this.ctx.events.emit("changed", ["ward", "monitors", `admission:${adm.id}`]);
  }

  addNote(actor: Actor, admissionId: string, textRaw: unknown): NoteDto {
    const t = text(textRaw);
    if (!t) throw new DomainError(422, "The note is empty.");
    if (t.length > MAX_NOTE) throw new DomainError(422, `A note can have at most ${MAX_NOTE} characters.`);
    const adm = this.active(admissionId);
    const note: Note = { id: this.ctx.newId(), admissionId: adm.id, authorId: actor.id, text: t, createdAt: this.ctx.clock.now().toISOString() };
    this.ctx.store.notes.insert(note);
    this.ctx.events.emit("changed", [`admission:${adm.id}`, "handover"]);
    return noteDto(this.ctx, note);
  }

  /** Patient id of an admission, for the access log. */
  patientOf(admissionId: string): string {
    const adm = this.ctx.store.admissions.byId(admissionId);
    if (!adm) throw new DomainError(404, "Admission not found.");
    return adm.patientId;
  }

  private active(id: string): Admission {
    const adm = this.ctx.store.admissions.byId(id);
    if (!adm) throw new DomainError(404, "Admission not found.");
    if (adm.dischargedAt) throw new DomainError(409, "The patient has already been discharged.");
    return adm;
  }
}
