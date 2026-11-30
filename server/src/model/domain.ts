/**
 * CareFlow domain model.
 * Implements the conceptual UML class diagram of the A1 specification (Figure 3)
 * and specs/design.md, section "Domain model". Framework-independent on purpose
 * (see L9/W10: "a well-engineered domain model is portable across frameworks").
 */

export type Id = string;

export enum Role {
  Patient = "patient",
  Physician = "physician",
  Nurse = "nurse",
  Admin = "admin",
  Engineer = "engineer",
  Dpo = "dpo",
}

export const STAFF_ROLES: readonly Role[] = [Role.Physician, Role.Nurse, Role.Admin, Role.Engineer, Role.Dpo];

/** A person who can log in (staff member or patient). */
export interface User {
  id: Id;
  username: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  /** Departments the staff member works in (treatment team membership, C4-F2). */
  departmentIds: Id[];
  /** Set when role = patient. */
  patientId?: Id;
}

export interface Department {
  id: Id;
  name: string;
  specialty: string;
}

export interface Ward {
  id: Id;
  departmentId: Id;
  name: string;
}

export type BedStatus = "free" | "occupied" | "reserved" | "blocked";

export interface Bed {
  id: Id;
  wardId: Id;
  number: string;
  status: BedStatus;
  caseId?: Id;
}

export interface Patient {
  id: Id;
  name: string;
  dateOfBirth: string; // ISO date
  ahvNumber: string;
  insurance: string;
  allergies: string[];
  activeMedication: string[];
  mainDiagnosis?: string;
}

export type CaseType = "inpatient" | "outpatient";

/** A hospital case (stay or treatment episode) of a patient. */
export interface Case {
  id: Id;
  patientId: Id;
  type: CaseType;
  departmentId: Id;
  responsiblePhysicianId?: Id;
  bedId?: Id;
  admissionDate: string;
  dischargeDate?: string;
  isolation?: string;
}

/** Record section used for consent restrictions (C4-F3). */
export type RecordSection = "general" | "cardiology" | "psychiatry" | "lab";

export interface ClinicalNote {
  id: Id;
  patientId: Id;
  authorId: Id;
  section: RecordSection;
  text: string;
  createdAt: string;
}

export interface Order {
  id: Id;
  patientId: Id;
  description: string;
  status: "open" | "done";
  createdAt: string;
}

export type AppointmentType = "consultation" | "follow-up" | "urgent";

export interface Slot {
  id: Id;
  physicianId: Id;
  departmentId: Id;
  room: string;
  start: string; // ISO date-time
  durationMinutes: number;
}

export type AppointmentStatus = "booked" | "cancelled";

export interface Appointment {
  id: Id;
  slotId: Id;
  patientId: Id;
  physicianId: Id;
  departmentId: Id;
  room: string;
  start: string;
  durationMinutes: number;
  type: AppointmentType;
  status: AppointmentStatus;
  comment?: string;
  bookedBy: Id;
}

export type Urgency = "elective" | "urgent" | "emergency";

export interface OperatingRoom {
  id: Id;
  name: string;
  equipment: string[];
}

export type OperationStatus = "requested" | "scheduled" | "to-reschedule";

export interface Operation {
  id: Id;
  caseId: Id;
  patientId: Id;
  procedure: string;
  urgency: Urgency;
  durationMinutes: number;
  requiredEquipment: string[];
  surgeonId: Id;
  anaesthetistId: Id;
  requestedBy: Id;
  status: OperationStatus;
  roomId?: Id;
  plannedStart?: string;
}

export type DeviceType = "bedside-monitor" | "wearable-patch" | "infusion-pump";
export type DeviceStatus = "available" | "paired" | "maintenance";

export interface MedicalDevice {
  id: Id;
  serialNo: string;
  type: DeviceType;
  manufacturer: string;
  location: string;
  networkId: string;
  calibrationDue: string; // ISO date
  status: DeviceStatus;
  batteryPercent?: number;
  lastSeen?: string;
}

export interface DevicePairing {
  id: Id;
  deviceId: Id;
  patientId: Id;
  bedId?: Id;
  start: string;
  end?: string;
}

export type VitalSign = "heartRate" | "spo2" | "systolicBp" | "temperature";

export interface Observation {
  id: Id;
  patientId: Id;
  deviceId: Id;
  pairingId: Id;
  vitalSign: VitalSign;
  value: number;
  unit: string;
  timestamp: string;
  artefact: boolean;
}

export interface AlarmThreshold {
  patientId: Id;
  vitalSign: VitalSign;
  min?: number;
  max?: number;
  delaySeconds: number;
}

export type AlarmPriority = "high" | "medium" | "low";
export type AlarmStatus = "open" | "escalated" | "acknowledged";

export interface Alarm {
  id: Id;
  patientId: Id;
  wardId?: Id;
  vitalSign: VitalSign;
  value: number;
  priority: AlarmPriority;
  status: AlarmStatus;
  raisedAt: string;
  escalationLevel: 0 | 1 | 2; // 0 nurse, 1 on-call physician, 2 ward lead
  escalatedAt?: string;
  acknowledgedAt?: string;
  acknowledgedBy?: Id;
}

export type TransferStatus = "requested" | "accepted" | "in-transit" | "completed" | "rejected" | "cancelled";

export interface Transfer {
  id: Id;
  caseId: Id;
  patientId: Id;
  fromDepartmentId: Id;
  toDepartmentId: Id;
  reason: string;
  urgency: Urgency;
  status: TransferStatus;
  requestedBy: Id;
  requestedAt: string;
  targetBedId?: Id;
  rejectionReason?: string;
  completedAt?: string;
  history: { status: TransferStatus; at: string; by: Id }[];
}

export interface TransferSummary {
  transferId: Id;
  patientName: string;
  mainDiagnosis: string | null;
  activeMedication: string[];
  allergies: string[];
  openOrders: string[];
  lastVitalSigns: { vitalSign: VitalSign; value: number; unit: string; timestamp: string }[];
  isolation: string | null;
  responsiblePhysician: string | null;
  missingMandatoryFields: string[];
  generatedAt: string;
}

export type ConsentType = "share-with-gp" | "epr-upload" | "research" | "restrict-section";

export interface Consent {
  id: Id;
  patientId: Id;
  type: ConsentType;
  granted: boolean;
  section?: RecordSection;
  validFrom: string;
  validTo?: string;
  changedBy: Id;
  version: number;
}

export type AuditAction = "read" | "write" | "break-the-glass" | "export" | "login" | "consent-change";

export interface AuditLogEntry {
  seq: number;
  userId: Id;
  role: Role;
  patientId?: Id;
  dataItem: string;
  action: AuditAction;
  timestamp: string;
  justification?: string;
  prevHash: string;
  hash: string;
}

export interface EmergencyAccess {
  id: Id;
  userId: Id;
  patientId: Id;
  reason: string;
  grantedAt: string;
  expiresAt: string;
}

export interface Notification {
  id: Id;
  userId: Id;
  channel: "in-app";
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

/** Raised by services; mapped to HTTP status codes by the API layer. */
export class DomainError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 422,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
