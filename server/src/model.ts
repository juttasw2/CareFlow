/**
 * Domain model of CareFlow Release 1 (A1 Figure 3, conceptual class diagram).
 *
 * Following the feedback on A1, the Admission plays the role of the patient case: it ties a
 * patient to a bed for one stay, and every record of that stay (readings, manual observations,
 * NEWS2 scores, alarms, notes, handover items) references the admission.
 */
import type { Consciousness, NewsParameter, ParameterScore, RiskLevel, ScoreStatus, VitalParameter } from "../../shared/news2";
import type { AccessAction, AlarmPriority, AlarmState, Role } from "../../shared/types";

export type Id = string;

export interface User {
  id: Id;
  username: string;
  displayName: string;
  role: Role;
  passwordHash: string;
  active: boolean;
  createdAt: string;
}

export interface Ward {
  id: Id;
  code: string;
  name: string;
  beds: number;
}

/** Only the attributes of the domain model (C5-NF3). */
export interface Patient {
  id: Id;
  patientNumber: string;
  familyName: string;
  givenName: string;
  dateOfBirth: string;
  pregnant: boolean;
}

export interface Admission {
  id: Id;
  patientId: Id;
  wardId: Id;
  bed: number;
  admittedAt: string;
  admittedBy: Id;
  dischargedAt: string | null;
  dischargedBy: Id | null;
  /** Alarm level at which the last alarm was closed; lower or equal levels raise no new alarm (C2-F2). */
  alarmSuppressedLevel: number;
}

export interface Monitor {
  id: Id;
  serialNumber: string;
  type: string;
  apiKeyHash: string;
  active: boolean;
  registeredAt: string;
  registeredBy: Id | null;
}

export interface MonitorAssignment {
  id: Id;
  monitorId: Id;
  admissionId: Id;
  assignedAt: string;
  endedAt: string | null;
}

export interface VitalSignReading {
  id: number;
  admissionId: Id;
  monitorId: Id;
  parameter: VitalParameter;
  value: number;
  measuredAt: string;
  receivedAt: string;
}

export interface ManualObservation {
  id: Id;
  admissionId: Id;
  consciousness: Consciousness;
  supplementalOxygen: boolean;
  recordedAt: string;
  recordedBy: Id;
}

export interface News2Score {
  id: number;
  admissionId: Id;
  status: ScoreStatus;
  total: number | null;
  risk: RiskLevel | null;
  redScore: boolean;
  parameters: ParameterScore[];
  missing: NewsParameter[];
  notApplicableReason: string | null;
  /** When this score was first calculated. */
  calculatedAt: string;
  /** Last recalculation that gave the same result (identical consecutive scores are not duplicated). */
  lastCalculatedAt: string;
}

export interface Alarm {
  id: Id;
  admissionId: Id;
  scoreId: number | null;
  priority: AlarmPriority;
  state: AlarmState;
  raisedAt: string;
  triggerTotal: number;
  triggerRedScore: boolean;
  triggerSummary: string;
  priorityRaisedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: Id | null;
  escalatedAt: string | null;
  escalatedTo: Id | null;
  closedAt: string | null;
  closedBy: Id | null;
  closingNote: string | null;
}

export interface Note {
  id: Id;
  admissionId: Id;
  authorId: Id;
  text: string;
  createdAt: string;
}

export interface ShiftCheckIn {
  id: Id;
  userId: Id;
  wardId: Id;
  shiftKey: string;
  role: Role;
  checkedInAt: string;
}

export interface Handover {
  id: Id;
  wardId: Id;
  fromShift: string;
  toShift: string;
  createdAt: string;
  completedAt: string | null;
}

export interface HandoverItem {
  id: Id;
  handoverId: Id;
  admissionId: Id;
  outgoingNurse: Id | null;
  remark: string;
  remarkBy: Id | null;
  remarkAt: string | null;
  confirmedBy: Id | null;
  confirmedAt: string | null;
  flaggedAt: string | null;
}

export interface AccessLogEntry {
  seq: number;
  at: string;
  userId: Id;
  role: Role;
  patientId: Id | null;
  action: AccessAction;
  what: string;
  prevHash: string;
  hash: string;
}

export interface RejectedReading {
  id: number;
  receivedAt: string;
  monitorId: Id | null;
  reason: string;
  detail: string;
}

/** The signed-in user performing an action. */
export interface Actor {
  id: Id;
  role: Role;
  displayName: string;
}

/** Error with an HTTP status, raised by services and mapped by the web layer. */
export class DomainError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string, public readonly details?: Record<string, unknown>) {
    super(message);
  }
}
