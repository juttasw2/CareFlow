/** Typed access to the CareFlow REST API (see specs/design.md, section "API"). */

export type Role = "patient" | "physician" | "nurse" | "admin" | "engineer" | "dpo";
export type VitalSign = "heartRate" | "spo2" | "systolicBp" | "temperature";

export interface UserView { id: string; username: string; displayName: string; role: Role; departmentIds: string[]; patientId?: string }
export interface Department { id: string; name: string; specialty: string }
export interface Ward { id: string; departmentId: string; name: string }
export interface Me { user: UserView; wards: Ward[]; departments: Department[] }
export interface Slot { id: string; physicianId: string; physician?: string; departmentId: string; room: string; start: string; durationMinutes: number }
export interface Appointment { id: string; slotId: string; patientId: string; patientName?: string; physician?: string; department?: string; room: string; start: string; durationMinutes: number; type: string; status: string; comment?: string }
export interface Notification { id: string; title: string; body: string; createdAt: string; read: boolean }
export interface Threshold { vitalSign: VitalSign; min?: number; max?: number; delaySeconds: number }
export interface Alarm { id: string; patientId: string; vitalSign: VitalSign; value: number; priority: "high" | "medium" | "low"; status: string; raisedAt: string; escalationLevel: number }
export interface DashboardPatient {
  bed: string; patientId: string; patientName: string; thresholds: Threshold[];
  latest: Partial<Record<VitalSign, { value: number; unit: string; timestamp: string }>>;
  trend: Partial<Record<VitalSign, number[]>>; alarms: Alarm[];
  devices: { id: string; serialNo: string; type: string; batteryPercent?: number }[];
}
export interface Dashboard { ward: Ward; generatedAt: string; patients: DashboardPatient[]; alarms: Alarm[] }
export interface PatientListItem { id: string; name: string; dateOfBirth: string; caseId?: string; caseType?: string; department?: string; departmentId?: string; bed?: string; inTeam: boolean }
export interface Note { id: string; section: string; text: string; createdAt: string; author?: string }
export interface PatientRecord {
  accessBasis: string;
  patient: { id: string; name: string; dateOfBirth: string; ahvNumber: string; insurance: string; allergies: string[]; activeMedication: string[]; mainDiagnosis?: string };
  cases: { id: string; type: string; department?: string; responsiblePhysician?: string; bed?: string; admissionDate: string; dischargeDate?: string }[];
  notes: Note[]; hiddenSections: string[];
  orders: { id: string; description: string; status: string }[];
  thresholds: Threshold[];
  observations: { vitalSign: VitalSign; value: number; unit: string; timestamp: string }[];
  alarms: Alarm[];
}
export interface Device {
  id: string; serialNo: string; type: string; manufacturer: string; location: string; calibrationDue: string; status: string;
  batteryPercent?: number; lastSeen?: string; connection: string; calibrationState: string; pairedPatientId?: string; pairedPatientName?: string;
}
export interface Bed { id: string; wardId: string; number: string; status: string; patientName?: string }
export interface Transfer {
  id: string; patientId: string; patientName: string; from: string; to: string; fromDepartmentId: string; toDepartmentId: string;
  reason: string; urgency: string; status: string; requestedAt: string; targetBedId?: string; rejectionReason?: string;
}
export interface TransferSummary {
  patientName: string; mainDiagnosis: string | null; activeMedication: string[]; allergies: string[]; openOrders: string[];
  lastVitalSigns: { vitalSign: VitalSign; value: number; unit: string; timestamp: string }[];
  isolation: string | null; responsiblePhysician: string | null; missingMandatoryFields: string[]; generatedAt: string;
}
export interface Operation {
  id: string; patientName?: string; procedure: string; urgency: string; durationMinutes: number; requiredEquipment: string[];
  surgeon?: string; anaesthetist?: string; status: string; room?: string; plannedStart?: string;
}
export interface OrProposal { roomId: string; roomName: string; start: string }
export interface Consent { id: string; type: string; granted: boolean; section?: string; validFrom: string; validTo?: string; version: number }
export interface AccessLogEntry { timestamp: string; who: string; role: string; action: string; dataItem: string; justification?: string }
export interface AuditEntry { seq: number; user?: string; role: string; patientName?: string; dataItem: string; action: string; timestamp: string; justification?: string; hash: string }

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly details?: unknown) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url !== "/auth/login" && url !== "/auth/me") window.dispatchEvent(new CustomEvent("careflow:logged-out"));
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`, data.details);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>("GET", url),
  post: <T>(url: string, body: unknown = {}) => request<T>("POST", url, body),
  put: <T>(url: string, body: unknown) => request<T>("PUT", url, body),
  del: <T>(url: string) => request<T>("DELETE", url),
};
