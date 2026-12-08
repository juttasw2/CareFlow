import type { VitalParameter } from "../../../shared/news2";
import type { Role } from "../../../shared/types";
import type {
  AccessLogEntry, Admission, Alarm, Handover, HandoverItem, Id, ManualObservation, Monitor, MonitorAssignment,
  News2Score, Note, Patient, RejectedReading, ShiftCheckIn, User, VitalSignReading, Ward,
} from "../model";
import { Db } from "./db";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const bool = (v: unknown) => v === 1 || v === true;

const toUser = (r: Row): User => ({
  id: r.id, username: r.username, displayName: r.display_name, role: r.role, passwordHash: r.password_hash,
  active: bool(r.active), createdAt: r.created_at,
});
const toPatient = (r: Row): Patient => ({
  id: r.id, patientNumber: r.patient_number, familyName: r.family_name, givenName: r.given_name,
  dateOfBirth: r.date_of_birth, pregnant: bool(r.pregnant),
});
const toAdmission = (r: Row): Admission => ({
  id: r.id, patientId: r.patient_id, wardId: r.ward_id, bed: r.bed, admittedAt: r.admitted_at, admittedBy: r.admitted_by,
  dischargedAt: r.discharged_at, dischargedBy: r.discharged_by, alarmSuppressedLevel: r.alarm_suppressed_level,
});
const toMonitor = (r: Row): Monitor => ({
  id: r.id, serialNumber: r.serial_number, type: r.type, apiKeyHash: r.api_key_hash, active: bool(r.active),
  registeredAt: r.registered_at, registeredBy: r.registered_by,
});
const toAssignment = (r: Row): MonitorAssignment => ({
  id: r.id, monitorId: r.monitor_id, admissionId: r.admission_id, assignedAt: r.assigned_at, endedAt: r.ended_at,
});
const toReading = (r: Row): VitalSignReading => ({
  id: r.id, admissionId: r.admission_id, monitorId: r.monitor_id, parameter: r.parameter, value: r.value,
  measuredAt: r.measured_at, receivedAt: r.received_at,
});
const toObservation = (r: Row): ManualObservation => ({
  id: r.id, admissionId: r.admission_id, consciousness: r.consciousness, supplementalOxygen: bool(r.supplemental_oxygen),
  recordedAt: r.recorded_at, recordedBy: r.recorded_by,
});
const toScore = (r: Row): News2Score => ({
  id: r.id, admissionId: r.admission_id, status: r.status, total: r.total, risk: r.risk, redScore: bool(r.red_score),
  parameters: JSON.parse(r.parameters), missing: JSON.parse(r.missing), notApplicableReason: r.not_applicable_reason,
  calculatedAt: r.calculated_at, lastCalculatedAt: r.last_calculated_at,
});
const toAlarm = (r: Row): Alarm => ({
  id: r.id, admissionId: r.admission_id, scoreId: r.score_id, priority: r.priority, state: r.state, raisedAt: r.raised_at,
  triggerTotal: r.trigger_total, triggerRedScore: bool(r.trigger_red_score), triggerSummary: r.trigger_summary,
  priorityRaisedAt: r.priority_raised_at, acknowledgedAt: r.acknowledged_at, acknowledgedBy: r.acknowledged_by,
  escalatedAt: r.escalated_at, escalatedTo: r.escalated_to, closedAt: r.closed_at, closedBy: r.closed_by, closingNote: r.closing_note,
});
const toNote = (r: Row): Note => ({ id: r.id, admissionId: r.admission_id, authorId: r.author_id, text: r.text, createdAt: r.created_at });
const toCheckIn = (r: Row): ShiftCheckIn => ({
  id: r.id, userId: r.user_id, wardId: r.ward_id, shiftKey: r.shift_key, role: r.role, checkedInAt: r.checked_in_at,
});
const toHandover = (r: Row): Handover => ({
  id: r.id, wardId: r.ward_id, fromShift: r.from_shift, toShift: r.to_shift, createdAt: r.created_at, completedAt: r.completed_at,
});
const toItem = (r: Row): HandoverItem => ({
  id: r.id, handoverId: r.handover_id, admissionId: r.admission_id, outgoingNurse: r.outgoing_nurse, remark: r.remark,
  remarkBy: r.remark_by, remarkAt: r.remark_at, confirmedBy: r.confirmed_by, confirmedAt: r.confirmed_at, flaggedAt: r.flagged_at,
});
const toAccess = (r: Row): AccessLogEntry => ({
  seq: r.seq, at: r.at, userId: r.user_id, role: r.role, patientId: r.patient_id, action: r.action, what: r.what,
  prevHash: r.prev_hash, hash: r.hash,
});
const toRejected = (r: Row): RejectedReading => ({ id: r.id, receivedAt: r.received_at, monitorId: r.monitor_id, reason: r.reason, detail: r.detail });

const one = <T>(r: Row | undefined, map: (r: Row) => T): T | undefined => (r ? map(r) : undefined);

/**
 * Data access layer (A1 Table 3): the single place for database queries.
 * Services never write SQL themselves.
 */
export class Store {
  constructor(readonly db: Db) {}

  tx<T>(fn: () => T): T {
    return this.db.tx(fn);
  }

  meta = {
    get: (key: string) => this.db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value,
    set: (key: string, value: string) => this.db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value),
  };

  wards = {
    insert: (w: Ward) => this.db.run("INSERT INTO ward (id, code, name, beds) VALUES (?, ?, ?, ?)", w.id, w.code, w.name, w.beds),
    first: () => one(this.db.get<Row>("SELECT * FROM ward ORDER BY id LIMIT 1"), (r) => ({ id: r.id, code: r.code, name: r.name, beds: r.beds }) as Ward),
  };

  users = {
    insert: (u: User) => this.db.run(
      "INSERT INTO user_account (id, username, display_name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      u.id, u.username, u.displayName, u.role, u.passwordHash, u.active, u.createdAt),
    update: (u: User) => this.db.run(
      "UPDATE user_account SET display_name = ?, role = ?, password_hash = ?, active = ? WHERE id = ?",
      u.displayName, u.role, u.passwordHash, u.active, u.id),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM user_account WHERE id = ?", id), toUser),
    byUsername: (username: string) => one(this.db.get<Row>("SELECT * FROM user_account WHERE username = ?", username), toUser),
    all: () => this.db.all<Row>("SELECT * FROM user_account ORDER BY role, display_name").map(toUser),
    byRole: (role: Role) => this.db.all<Row>("SELECT * FROM user_account WHERE role = ? ORDER BY display_name", role).map(toUser),
    passwordHashes: () => this.db.all<{ password_hash: string }>("SELECT password_hash FROM user_account").map((r) => r.password_hash),
  };

  loginAttempts = {
    get: (username: string) => this.db.get<{ failures: number; first_failure_at: string; locked_until: string | null }>(
      "SELECT failures, first_failure_at, locked_until FROM login_attempt WHERE username = ?", username),
    save: (username: string, failures: number, firstFailureAt: string, lockedUntil: string | null) => this.db.run(
      `INSERT INTO login_attempt (username, failures, first_failure_at, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET failures = excluded.failures, first_failure_at = excluded.first_failure_at, locked_until = excluded.locked_until`,
      username, failures, firstFailureAt, lockedUntil),
    clear: (username: string) => this.db.run("DELETE FROM login_attempt WHERE username = ?", username),
  };

  patients = {
    insert: (p: Patient) => this.db.run(
      "INSERT INTO patient (id, patient_number, family_name, given_name, date_of_birth, pregnant) VALUES (?, ?, ?, ?, ?, ?)",
      p.id, p.patientNumber, p.familyName, p.givenName, p.dateOfBirth, p.pregnant),
    update: (p: Patient) => this.db.run(
      "UPDATE patient SET family_name = ?, given_name = ?, date_of_birth = ?, pregnant = ? WHERE id = ?",
      p.familyName, p.givenName, p.dateOfBirth, p.pregnant, p.id),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM patient WHERE id = ?", id), toPatient),
    byNumber: (n: string) => one(this.db.get<Row>("SELECT * FROM patient WHERE patient_number = ?", n), toPatient),
    all: () => this.db.all<Row>("SELECT * FROM patient ORDER BY family_name, given_name").map(toPatient),
  };

  admissions = {
    insert: (a: Admission) => this.db.run(
      "INSERT INTO admission (id, patient_id, ward_id, bed, admitted_at, admitted_by, discharged_at, discharged_by, alarm_suppressed_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      a.id, a.patientId, a.wardId, a.bed, a.admittedAt, a.admittedBy, a.dischargedAt, a.dischargedBy, a.alarmSuppressedLevel),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM admission WHERE id = ?", id), toAdmission),
    active: (wardId: Id) => this.db.all<Row>("SELECT * FROM admission WHERE ward_id = ? AND discharged_at IS NULL ORDER BY bed", wardId).map(toAdmission),
    activeInBed: (wardId: Id, bed: number) => one(this.db.get<Row>("SELECT * FROM admission WHERE ward_id = ? AND bed = ? AND discharged_at IS NULL", wardId, bed), toAdmission),
    forPatient: (patientId: Id) => this.db.all<Row>("SELECT * FROM admission WHERE patient_id = ? ORDER BY admitted_at", patientId).map(toAdmission),
    activeForPatient: (patientId: Id) => one(this.db.get<Row>("SELECT * FROM admission WHERE patient_id = ? AND discharged_at IS NULL", patientId), toAdmission),
    /** Admissions that were on the ward at some time in [from, to). */
    overlapping: (wardId: Id, from: string, to: string) => this.db.all<Row>(
      "SELECT * FROM admission WHERE ward_id = ? AND admitted_at < ? AND (discharged_at IS NULL OR discharged_at > ?) ORDER BY bed", wardId, to, from).map(toAdmission),
    discharge: (id: Id, at: string, by: Id) => this.db.run("UPDATE admission SET discharged_at = ?, discharged_by = ? WHERE id = ?", at, by, id),
    setSuppressedLevel: (id: Id, level: number) => this.db.run("UPDATE admission SET alarm_suppressed_level = ? WHERE id = ?", level, id),
  };

  monitors = {
    insert: (m: Monitor) => this.db.run(
      "INSERT INTO monitor (id, serial_number, type, api_key_hash, active, registered_at, registered_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
      m.id, m.serialNumber, m.type, m.apiKeyHash, m.active, m.registeredAt, m.registeredBy),
    setActive: (id: Id, active: boolean) => this.db.run("UPDATE monitor SET active = ? WHERE id = ?", active, id),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM monitor WHERE id = ?", id), toMonitor),
    bySerial: (serial: string) => one(this.db.get<Row>("SELECT * FROM monitor WHERE serial_number = ?", serial), toMonitor),
    byKeyHash: (hash: string) => one(this.db.get<Row>("SELECT * FROM monitor WHERE api_key_hash = ?", hash), toMonitor),
    all: () => this.db.all<Row>("SELECT * FROM monitor ORDER BY serial_number").map(toMonitor),
    lastReadingAt: (monitorId: Id) => this.db.get<{ t: string | null }>("SELECT MAX(received_at) AS t FROM vital_sign_reading WHERE monitor_id = ?", monitorId)?.t ?? null,
  };

  assignments = {
    insert: (a: MonitorAssignment) => this.db.run(
      "INSERT INTO monitor_assignment (id, monitor_id, admission_id, assigned_at, ended_at) VALUES (?, ?, ?, ?, ?)",
      a.id, a.monitorId, a.admissionId, a.assignedAt, a.endedAt),
    end: (id: Id, at: string) => this.db.run("UPDATE monitor_assignment SET ended_at = ? WHERE id = ?", at, id),
    activeForMonitor: (monitorId: Id) => one(this.db.get<Row>("SELECT * FROM monitor_assignment WHERE monitor_id = ? AND ended_at IS NULL", monitorId), toAssignment),
    activeForAdmission: (admissionId: Id) => one(this.db.get<Row>("SELECT * FROM monitor_assignment WHERE admission_id = ? AND ended_at IS NULL", admissionId), toAssignment),
    allActive: () => this.db.all<Row>("SELECT * FROM monitor_assignment WHERE ended_at IS NULL").map(toAssignment),
    forAdmission: (admissionId: Id) => this.db.all<Row>("SELECT * FROM monitor_assignment WHERE admission_id = ? ORDER BY assigned_at", admissionId).map(toAssignment),
  };

  readings = {
    insert: (r: Omit<VitalSignReading, "id">) => this.db.run(
      "INSERT INTO vital_sign_reading (admission_id, monitor_id, parameter, value, measured_at, received_at) VALUES (?, ?, ?, ?, ?, ?)",
      r.admissionId, r.monitorId, r.parameter, r.value, r.measuredAt, r.receivedAt),
    latest: (admissionId: Id, parameter: VitalParameter, notAfter: string) => one(this.db.get<Row>(
      "SELECT * FROM vital_sign_reading WHERE admission_id = ? AND parameter = ? AND measured_at <= ? ORDER BY measured_at DESC LIMIT 1",
      admissionId, parameter, notAfter), toReading),
    range: (admissionId: Id, parameter: VitalParameter, from: string, to: string) => this.db.all<Row>(
      "SELECT * FROM vital_sign_reading WHERE admission_id = ? AND parameter = ? AND measured_at >= ? AND measured_at <= ? ORDER BY measured_at",
      admissionId, parameter, from, to).map(toReading),
    /** Averages per time bucket for trend charts (C1-F6); keeps the response small for 24 hours of 5-second readings. */
    buckets: (admissionId: Id, parameter: VitalParameter, from: string, to: string, bucketMinutes: number) => this.db.all<{ t: string; v: number }>(
      `SELECT MIN(measured_at) AS t, AVG(value) AS v FROM vital_sign_reading
       WHERE admission_id = ? AND parameter = ? AND measured_at >= ? AND measured_at <= ?
       GROUP BY CAST((julianday(measured_at) - julianday(?)) * 1440 / ? AS INTEGER) ORDER BY t`,
      admissionId, parameter, from, to, from, bucketMinutes),
    count: () => this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM vital_sign_reading")?.n ?? 0,
    /** Last reading received from any of these monitors; one index lookup per monitor, so it stays fast with millions of rows (C6-NF2). */
    lastReceived: (monitorIds: Id[]) => monitorIds.reduce<string | null>((max, id) => {
      const t = this.db.get<{ t: string | null }>("SELECT MAX(received_at) AS t FROM vital_sign_reading WHERE monitor_id = ?", id)?.t ?? null;
      return t && (!max || t > max) ? t : max;
    }, null),
  };

  rejected = {
    insert: (r: Omit<RejectedReading, "id">) => this.db.run(
      "INSERT INTO rejected_reading (received_at, monitor_id, reason, detail) VALUES (?, ?, ?, ?)", r.receivedAt, r.monitorId, r.reason, r.detail),
    recent: (limit: number) => this.db.all<Row>("SELECT * FROM rejected_reading ORDER BY id DESC LIMIT ?", limit).map(toRejected),
    count: () => this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM rejected_reading")?.n ?? 0,
  };

  observations = {
    insert: (o: ManualObservation) => this.db.run(
      "INSERT INTO manual_observation (id, admission_id, consciousness, supplemental_oxygen, recorded_at, recorded_by) VALUES (?, ?, ?, ?, ?, ?)",
      o.id, o.admissionId, o.consciousness, o.supplementalOxygen, o.recordedAt, o.recordedBy),
    latest: (admissionId: Id, notAfter: string) => one(this.db.get<Row>(
      "SELECT * FROM manual_observation WHERE admission_id = ? AND recorded_at <= ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1", admissionId, notAfter), toObservation),
    forAdmission: (admissionId: Id) => this.db.all<Row>("SELECT * FROM manual_observation WHERE admission_id = ? ORDER BY recorded_at DESC, rowid DESC", admissionId).map(toObservation),
  };

  scores = {
    insert: (s: Omit<News2Score, "id">) => this.db.run(
      `INSERT INTO news2_score (admission_id, status, total, risk, red_score, parameters, missing, not_applicable_reason, calculated_at, last_calculated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      s.admissionId, s.status, s.total, s.risk, s.redScore, JSON.stringify(s.parameters), JSON.stringify(s.missing), s.notApplicableReason,
      s.calculatedAt, s.lastCalculatedAt).lastInsertRowid,
    touch: (id: number, at: string, parameters: News2Score["parameters"]) => this.db.run(
      "UPDATE news2_score SET last_calculated_at = ?, parameters = ? WHERE id = ?", at, JSON.stringify(parameters), id),
    byId: (id: number) => one(this.db.get<Row>("SELECT * FROM news2_score WHERE id = ?", id), toScore),
    latest: (admissionId: Id) => one(this.db.get<Row>("SELECT * FROM news2_score WHERE admission_id = ? ORDER BY calculated_at DESC, id DESC LIMIT 1", admissionId), toScore),
    /** Scores in [from, to] plus the last one before `from` (the value at the start of the range). */
    range: (admissionId: Id, from: string, to: string) => {
      const before = this.db.get<Row>("SELECT * FROM news2_score WHERE admission_id = ? AND calculated_at < ? ORDER BY calculated_at DESC, id DESC LIMIT 1", admissionId, from);
      const inside = this.db.all<Row>("SELECT * FROM news2_score WHERE admission_id = ? AND calculated_at >= ? AND calculated_at <= ? ORDER BY calculated_at, id", admissionId, from, to);
      return [...(before ? [before] : []), ...inside].map(toScore);
    },
  };

  alarms = {
    insert: (a: Alarm) => this.db.run(
      `INSERT INTO alarm (id, admission_id, score_id, priority, state, raised_at, trigger_total, trigger_red_score, trigger_summary, priority_raised_at,
        acknowledged_at, acknowledged_by, escalated_at, escalated_to, closed_at, closed_by, closing_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      a.id, a.admissionId, a.scoreId, a.priority, a.state, a.raisedAt, a.triggerTotal, a.triggerRedScore, a.triggerSummary, a.priorityRaisedAt,
      a.acknowledgedAt, a.acknowledgedBy, a.escalatedAt, a.escalatedTo, a.closedAt, a.closedBy, a.closingNote),
    update: (a: Alarm) => this.db.run(
      `UPDATE alarm SET priority = ?, state = ?, priority_raised_at = ?, acknowledged_at = ?, acknowledged_by = ?, escalated_at = ?, escalated_to = ?,
        closed_at = ?, closed_by = ?, closing_note = ? WHERE id = ?`,
      a.priority, a.state, a.priorityRaisedAt, a.acknowledgedAt, a.acknowledgedBy, a.escalatedAt, a.escalatedTo, a.closedAt, a.closedBy, a.closingNote, a.id),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM alarm WHERE id = ?", id), toAlarm),
    openFor: (admissionId: Id) => one(this.db.get<Row>("SELECT * FROM alarm WHERE admission_id = ? AND state <> 'closed'", admissionId), toAlarm),
    open: () => this.db.all<Row>("SELECT * FROM alarm WHERE state <> 'closed' ORDER BY raised_at").map(toAlarm),
    forAdmission: (admissionId: Id) => this.db.all<Row>("SELECT * FROM alarm WHERE admission_id = ? ORDER BY raised_at DESC", admissionId).map(toAlarm),
    raisedBetween: (from: string, to: string) => this.db.all<Row>("SELECT * FROM alarm WHERE raised_at >= ? AND raised_at < ? ORDER BY raised_at", from, to).map(toAlarm),
    /** Alarms of an admission that were open at some time in [from, to). */
    activeDuring: (admissionId: Id, from: string, to: string) => this.db.all<Row>(
      "SELECT * FROM alarm WHERE admission_id = ? AND raised_at < ? AND (closed_at IS NULL OR closed_at >= ?) ORDER BY raised_at", admissionId, to, from).map(toAlarm),
    closedBetween: (from: string, to: string) => this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM alarm WHERE closed_at >= ? AND closed_at < ?", from, to)?.n ?? 0,
    escalatedTo: (userId: Id) => this.db.all<Row>("SELECT * FROM alarm WHERE escalated_to = ? ORDER BY escalated_at DESC", userId).map(toAlarm),
  };

  notes = {
    insert: (n: Note) => this.db.run("INSERT INTO note (id, admission_id, author_id, text, created_at) VALUES (?, ?, ?, ?, ?)", n.id, n.admissionId, n.authorId, n.text, n.createdAt),
    forAdmission: (admissionId: Id) => this.db.all<Row>("SELECT * FROM note WHERE admission_id = ? ORDER BY created_at DESC", admissionId).map(toNote),
  };

  checkIns = {
    insert: (c: ShiftCheckIn) => this.db.run(
      "INSERT OR IGNORE INTO shift_check_in (id, user_id, ward_id, shift_key, role, checked_in_at) VALUES (?, ?, ?, ?, ?, ?)",
      c.id, c.userId, c.wardId, c.shiftKey, c.role, c.checkedInAt),
    forShift: (wardId: Id, shiftKey: string) => this.db.all<Row>(
      "SELECT * FROM shift_check_in WHERE ward_id = ? AND shift_key = ? ORDER BY checked_in_at", wardId, shiftKey).map(toCheckIn),
    forUser: (userId: Id, shiftKeys: string[]) => shiftKeys.length === 0 ? [] : this.db.all<Row>(
      `SELECT * FROM shift_check_in WHERE user_id = ? AND shift_key IN (${shiftKeys.map(() => "?").join(",")})`, userId, ...shiftKeys).map(toCheckIn),
  };

  handovers = {
    insert: (h: Handover) => this.db.run(
      "INSERT INTO handover (id, ward_id, from_shift, to_shift, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?)",
      h.id, h.wardId, h.fromShift, h.toShift, h.createdAt, h.completedAt),
    byFromShift: (wardId: Id, fromShift: string) => one(this.db.get<Row>("SELECT * FROM handover WHERE ward_id = ? AND from_shift = ?", wardId, fromShift), toHandover),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM handover WHERE id = ?", id), toHandover),
    complete: (id: Id, at: string) => this.db.run("UPDATE handover SET completed_at = ? WHERE id = ?", at, id),
    all: () => this.db.all<Row>("SELECT * FROM handover ORDER BY from_shift").map(toHandover),
  };

  handoverItems = {
    insert: (i: HandoverItem) => this.db.run(
      `INSERT INTO handover_item (id, handover_id, admission_id, outgoing_nurse, remark, remark_by, remark_at, confirmed_by, confirmed_at, flagged_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      i.id, i.handoverId, i.admissionId, i.outgoingNurse, i.remark, i.remarkBy, i.remarkAt, i.confirmedBy, i.confirmedAt, i.flaggedAt),
    byId: (id: Id) => one(this.db.get<Row>("SELECT * FROM handover_item WHERE id = ?", id), toItem),
    forHandover: (handoverId: Id) => this.db.all<Row>("SELECT * FROM handover_item WHERE handover_id = ?", handoverId).map(toItem),
    setRemark: (id: Id, remark: string, by: Id, at: string) => this.db.run("UPDATE handover_item SET remark = ?, remark_by = ?, remark_at = ? WHERE id = ?", remark, by, at, id),
    confirm: (id: Id, by: Id, at: string) => this.db.run("UPDATE handover_item SET confirmed_by = ?, confirmed_at = ? WHERE id = ?", by, at, id),
    setOutgoing: (id: Id, userId: Id) => this.db.run("UPDATE handover_item SET outgoing_nurse = ? WHERE id = ?", userId, id),
    flag: (id: Id, at: string) => this.db.run("UPDATE handover_item SET flagged_at = ? WHERE id = ?", at, id),
    forHandovers: (handoverIds: Id[]) => handoverIds.length === 0 ? [] : this.db.all<Row>(
      `SELECT * FROM handover_item WHERE handover_id IN (${handoverIds.map(() => "?").join(",")})`, ...handoverIds).map(toItem),
    unconfirmedFlagged: () => this.db.all<Row>("SELECT * FROM handover_item WHERE flagged_at IS NOT NULL AND confirmed_at IS NULL").map(toItem),
  };

  accessLog = {
    insert: (e: AccessLogEntry) => this.db.run(
      "INSERT INTO access_log (seq, at, user_id, role, patient_id, action, what, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      e.seq, e.at, e.userId, e.role, e.patientId, e.action, e.what, e.prevHash, e.hash),
    last: () => one(this.db.get<Row>("SELECT * FROM access_log ORDER BY seq DESC LIMIT 1"), toAccess),
    all: () => this.db.all<Row>("SELECT * FROM access_log ORDER BY seq").map(toAccess),
    query: (patientId: Id | null, from: string | null, to: string | null, limit: number) => this.db.all<Row>(
      `SELECT * FROM access_log WHERE (? IS NULL OR patient_id = ?) AND (? IS NULL OR at >= ?) AND (? IS NULL OR at < ?) ORDER BY seq DESC LIMIT ?`,
      patientId, patientId, from, from, to, to, limit).map(toAccess),
    count: () => this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM access_log")?.n ?? 0,
  };
}
