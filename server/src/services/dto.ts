import { ageInYears, colourBand } from "../../../shared/news2";
import type { AlarmDto, ManualObservationDto, NoteDto, PatientSummary, ScoreDto, UserDto } from "../../../shared/types";
import type { Admission, Alarm, ManualObservation, News2Score, Note, Patient, User } from "../model";
import { addMs, MINUTE, type ServiceContext } from "./context";

/** Minutes until an unacknowledged medium alarm is escalated (C2-F4). */
export const ESCALATION_MINUTES = 10;

export function initials(name: string): string {
  const parts = name.replace(/^Dr\.\s*/, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function userDto(u: User): UserDto {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role, active: u.active, initials: initials(u.displayName), createdAt: u.createdAt };
}

export function patientDisplayName(p: Pick<Patient, "familyName" | "givenName">): string {
  return `${p.familyName.toUpperCase()}, ${p.givenName}`;
}

export function patientSummary(p: Patient, now: Date): PatientSummary {
  return {
    familyName: p.familyName, givenName: p.givenName, displayName: patientDisplayName(p),
    age: ageInYears(p.dateOfBirth, now), pregnant: p.pregnant,
  };
}

export function scoreDto(s: News2Score | undefined): ScoreDto | null {
  if (!s) return null;
  return {
    status: s.status, total: s.total, risk: s.risk, redScore: s.redScore, band: colourBand(s),
    parameters: s.parameters, missing: s.missing, calculatedAt: s.lastCalculatedAt,
    notApplicableReason: s.notApplicableReason ?? undefined,
  };
}

/** Resolves user names with a small cache per request. */
export function nameResolver(ctx: ServiceContext) {
  const cache = new Map<string, string>();
  return (id: string | null): string | null => {
    if (!id) return null;
    let n = cache.get(id);
    if (n === undefined) {
      n = ctx.store.users.byId(id)?.displayName ?? "Unknown user";
      cache.set(id, n);
    }
    return n;
  };
}

export function alarmDto(ctx: ServiceContext, a: Alarm, name = nameResolver(ctx), admission?: Admission, patient?: Patient): AlarmDto {
  const adm = admission ?? ctx.store.admissions.byId(a.admissionId)!;
  const pat = patient ?? ctx.store.patients.byId(adm.patientId)!;
  return {
    id: a.id, admissionId: a.admissionId, bed: adm.bed, patientName: patientDisplayName(pat),
    priority: a.priority, state: a.state, raisedAt: a.raisedAt, triggerTotal: a.triggerTotal, triggerRedScore: a.triggerRedScore,
    triggerSummary: a.triggerSummary, priorityRaisedAt: a.priorityRaisedAt,
    acknowledgedAt: a.acknowledgedAt, acknowledgedBy: name(a.acknowledgedBy),
    escalatedAt: a.escalatedAt, escalatedTo: name(a.escalatedTo),
    closedAt: a.closedAt, closedBy: a.closedAt ? (name(a.closedBy) ?? "CareFlow (automatic)") : null, closingNote: a.closingNote,
    escalationDueAt: a.state === "raised" && a.priority === "medium" ? addMs(a.raisedAt, ESCALATION_MINUTES * MINUTE) : null,
  };
}

export function observationDto(o: ManualObservation, name: (id: string | null) => string | null): ManualObservationDto {
  return { id: o.id, consciousness: o.consciousness, supplementalOxygen: o.supplementalOxygen, recordedAt: o.recordedAt, recordedBy: name(o.recordedBy) ?? "" };
}

export function noteDto(ctx: ServiceContext, n: Note): NoteDto {
  const author = ctx.store.users.byId(n.authorId);
  return { id: n.id, text: n.text, author: author?.displayName ?? "Unknown user", authorRole: author?.role ?? "nurse", createdAt: n.createdAt };
}
