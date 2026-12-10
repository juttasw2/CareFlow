/**
 * Data transfer objects of the REST API (specs/design.md, section "API").
 * Shared by the server (responses) and the React client (requests), so both sides agree on one contract.
 */
import type { ColourBand, Consciousness, NewsParameter, ParameterScore, RiskLevel, ScoreStatus, VitalParameter } from "./news2";
import type { Shift } from "./time";

export type Role = "nurse" | "head_nurse" | "doctor" | "admin";

export const ROLE_LABEL: Record<Role, string> = {
  nurse: "Nurse",
  head_nurse: "Head nurse",
  doctor: "Doctor",
  admin: "Administrator",
};

export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  active: boolean;
  initials: string;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto;
  /** First page after sign-in, depends on the role (C4-F1). */
  startPage: string;
  idleMinutes: number;
}

export interface MetaDto {
  demo: boolean;
  now: string;
  ward: WardInfo;
  timeZone: string;
}

export interface WardInfo {
  id: string;
  code: string;
  name: string;
  beds: number;
}

export interface CheckInDto {
  userId: string;
  name: string;
  role: Role;
  shiftKey: string;
  checkedInAt: string;
}

export interface ShiftStatusDto {
  now: string;
  current: Shift;
  next: Shift;
  doctorOnDuty: CheckInDto | null;
  nursesOnDuty: CheckInDto[];
  /** Shifts the signed-in user has checked in for (current and/or next). */
  myCheckIns: string[];
  /** Check-in for the next shift opens this many minutes before it starts. */
  nextCheckInOpensAt: string;
}

export interface ScoreDto {
  status: ScoreStatus;
  total: number | null;
  risk: RiskLevel | null;
  redScore: boolean;
  band: ColourBand;
  parameters: ParameterScore[];
  missing: NewsParameter[];
  calculatedAt: string;
  notApplicableReason?: string;
}

export type AlarmState = "raised" | "acknowledged" | "escalated" | "closed";
export type AlarmPriority = "medium" | "high";

export interface AlarmDto {
  id: string;
  admissionId: string;
  bed: number;
  patientName: string;
  priority: AlarmPriority;
  state: AlarmState;
  raisedAt: string;
  triggerTotal: number;
  triggerRedScore: boolean;
  /** Parameters that scored, e.g. "SpO₂ 92 (2), RR 23 (2), HR 112 (2)". */
  triggerSummary: string;
  priorityRaisedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  escalatedAt: string | null;
  escalatedTo: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closingNote: string | null;
  /** Escalation becomes due at this time if nobody acknowledges (C2-F4). */
  escalationDueAt: string | null;
}

export interface ManualObservationDto {
  id: string;
  consciousness: Consciousness;
  supplementalOxygen: boolean;
  recordedAt: string;
  recordedBy: string;
}

export interface NoteDto {
  id: string;
  text: string;
  author: string;
  authorRole: Role;
  createdAt: string;
}

export interface PatientSummary {
  familyName: string;
  givenName: string;
  /** "ROCHAT, Paul" (clinical convention: family name in capitals). */
  displayName: string;
  age: number;
  pregnant: boolean;
}

export interface MonitorLink {
  monitorId: string;
  serialNumber: string;
  lastReadingAt: string | null;
  /** True when a reading arrived in the last 30 seconds. */
  live: boolean;
}

export interface TileDto {
  bed: number;
  admissionId: string;
  patient: PatientSummary;
  monitor: MonitorLink | null;
  score: ScoreDto | null;
  /** Hourly maximum NEWS2 of the last 6 hours, oldest first (null = no complete score in that hour). */
  history: (number | null)[];
  alarm: AlarmDto | null;
  manual: ManualObservationDto | null;
  admittedAt: string;
  /** Since when the current colour band holds. */
  bandSince: string | null;
}

export interface WardDto {
  ward: WardInfo;
  now: string;
  shift: Shift;
  doctorOnDuty: CheckInDto | null;
  tiles: TileDto[];
  freeBeds: number[];
  openAlarms: AlarmDto[];
  closedThisShift: number;
  lastReadingAt: string | null;
}

export interface AdmissionDetailDto extends TileDto {
  patientId: string;
  patientNumber: string;
  dateOfBirth: string;
  admittedBy: string;
  dischargedAt: string | null;
  observations: ManualObservationDto[];
  notes: NoteDto[];
  alarms: AlarmDto[];
  activity: ActivityDto[];
}

export interface ActivityDto {
  kind: "admission" | "observation" | "note" | "alarm" | "priority" | "acknowledged" | "escalated" | "closed" | "monitor" | "discharge";
  at: string;
  title: string;
  text: string;
}

export interface TrendPoint { t: string; v: number }

export interface TrendDto {
  admissionId: string;
  hours: number;
  from: string;
  to: string;
  /** Step series of NEWS2 totals; null total = incomplete or not applicable. */
  news2: { t: string; total: number | null }[];
  vitals: Record<VitalParameter, TrendPoint[]>;
  alarms: AlarmDto[];
  observations: ManualObservationDto[];
}

export interface FreeMonitorDto {
  id: string;
  serialNumber: string;
  type: string;
}

export type TrendDirection = "rising" | "stable" | "declining" | "unknown";

export interface HandoverItemDto {
  id: string;
  admissionId: string;
  bed: number;
  patient: PatientSummary;
  currentScore: ScoreDto | null;
  highestScore: number | null;
  startScore: number | null;
  trend: TrendDirection;
  alarms: AlarmDto[];
  observationChanges: ManualObservationDto[];
  notes: NoteDto[];
  remark: string;
  remarkBy: string | null;
  remarkAt: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  outgoingNurse: string | null;
  overdue: boolean;
}

export interface HandoverDto {
  status: "open" | "completed";
  id: string | null;
  fromShift: Shift;
  toShift: Shift;
  availableAt: string;
  /** When the summary of the following shift becomes available. */
  nextAvailableAt: string;
  confirmBy: string;
  outgoingNurse: string | null;
  items: HandoverItemDto[];
  confirmed: number;
  total: number;
  canRemark: boolean;
  canConfirm: boolean;
  /** Why the signed-in user cannot remark or confirm, shown as help text. */
  hint: string | null;
}

export interface OverdueItemDto {
  itemId: string;
  bed: number;
  patientName: string;
  shiftKey: string;
  outgoingNurse: string | null;
  dueAt: string;
}

export interface ReportDto {
  week: string;
  from: string;
  to: string;
  alarms: { total: number; medium: number; high: number };
  acknowledgement: { count: number; medianMinutes: number | null; maxMinutes: number | null; within10: number };
  escalations: number;
  handover: { items: number; confirmedInTime: number; share: number | null };
  perDay: { date: string; medium: number; high: number; escalations: number }[];
  alarmList: AlarmDto[];
  overdue: OverdueItemDto[];
}

export interface MonitorDto {
  id: string;
  serialNumber: string;
  type: string;
  active: boolean;
  registeredAt: string;
  assignedBed: number | null;
  lastReadingAt: string | null;
}

export interface RegisteredMonitorDto extends MonitorDto {
  /** Shown once after registration; only a hash is stored (C1-F1). */
  apiKey: string;
}

export interface RejectedReadingDto {
  id: string;
  receivedAt: string;
  serialNumber: string | null;
  reason: string;
  detail: string;
}

export type AccessAction = "view" | "create" | "change" | "export";

export interface AccessLogEntryDto {
  seq: number;
  at: string;
  userName: string;
  username: string;
  role: Role;
  patientName: string | null;
  patientNumber: string | null;
  action: AccessAction;
  what: string;
}

export interface AccessLogPatientDto {
  id: string;
  patientNumber: string;
  displayName: string;
}

export interface AccessLogVerifyDto {
  valid: boolean;
  entries: number;
  brokenAt?: number;
}

export interface DemoDto {
  enabled: boolean;
  now: string;
  /** Story minute: minutes from 00:00 of the story day (the night of scenario S2). */
  minute: number;
  /** False while story time stands still (it moves only when the presenter moves it). */
  running: boolean;
  scene: string | null;
  /** Admission id per story patient (key such as "rochat"), for links in the presentation. */
  admissions: Record<string, string>;
  scenes: { id: string; title: string; time: string; minute: number; description: string }[];
}

/** Messages on the WebSocket push channel (C2-F1, C6-NF1). They carry no patient data. */
export type PushMessage =
  | { type: "hello"; now: string }
  | { type: "changed"; topics: string[]; now: string }
  | { type: "alarm"; event: "raised" | "escalated" | "priority" | "recurred"; alarmId: string; bed: number; priority: AlarmPriority; now: string }
  | { type: "reload"; reason: string };

export interface ApiError {
  error: string;
  code?: string;
}
