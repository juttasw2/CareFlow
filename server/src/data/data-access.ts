import type {
  Alarm, AlarmThreshold, Appointment, AuditLogEntry, Bed, Case, ClinicalNote, Consent, Department,
  DevicePairing, EmergencyAccess, Id, MedicalDevice, Notification, Observation, Operation, OperatingRoom,
  Order, Patient, Slot, Transfer, User, Ward,
} from "../model/domain";

/**
 * Data tier abstraction (design.md, decision D3).
 * Services only depend on this interface, so the in-memory store used for the
 * prototype can be replaced by a PostgreSQL implementation (pg) without touching
 * business logic - the DataAccess pattern from lecture L9 / W10.
 */
export interface Collection<T extends { id: Id }> {
  get(id: Id): T | undefined;
  all(): T[];
  find(predicate: (item: T) => boolean): T[];
  insert(item: T): T;
  update(item: T): T;
}

/** Append-only store: entries can be added and read, never changed or deleted (C4-F5). */
export interface AppendOnlyLog<T> {
  append(entry: T): T;
  all(): readonly T[];
  last(): T | undefined;
}

export interface DataAccess {
  users: Collection<User>;
  departments: Collection<Department>;
  wards: Collection<Ward>;
  beds: Collection<Bed>;
  patients: Collection<Patient>;
  cases: Collection<Case>;
  notes: Collection<ClinicalNote>;
  orders: Collection<Order>;
  slots: Collection<Slot>;
  appointments: Collection<Appointment>;
  operatingRooms: Collection<OperatingRoom>;
  operations: Collection<Operation>;
  devices: Collection<MedicalDevice>;
  pairings: Collection<DevicePairing>;
  observations: Collection<Observation>;
  thresholds: Collection<AlarmThreshold & { id: Id }>;
  alarms: Collection<Alarm>;
  transfers: Collection<Transfer>;
  consents: Collection<Consent>;
  emergencyAccess: Collection<EmergencyAccess>;
  notifications: Collection<Notification>;
  audit: AppendOnlyLog<AuditLogEntry>;
}
