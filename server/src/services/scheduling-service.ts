import {
  DomainError, Role, type Appointment, type AppointmentType, type Bed, type Id, type Operation,
  type Slot, type Urgency, type User,
} from "../model/domain";
import type { AuditService } from "./audit-service";
import { HOUR, MINUTE, overlaps, type ServiceContext } from "./context";
import type { NotificationService } from "./notification-service";

export interface SlotQuery {
  departmentId?: Id;
  physicianId?: Id;
  from?: string;
  to?: string;
}

export interface BookingRequest {
  slotId: Id;
  patientId?: Id;
  type: AppointmentType;
  comment?: string;
}

export interface OperationRequest {
  caseId: Id;
  procedure: string;
  urgency: Urgency;
  durationMinutes: number;
  requiredEquipment: string[];
  surgeonId: Id;
  anaesthetistId: Id;
}

export interface OrProposal {
  roomId: Id;
  roomName: string;
  start: string;
}

const MAX_OPEN_BOOKINGS_PER_DEPARTMENT = 3;
const PATIENT_CANCEL_LIMIT_HOURS = 24;
const OR_DAY_START_HOUR = 8;
const OR_DAY_END_HOUR = 17;
const OR_STEP_MINUTES = 30;
const OR_SEARCH_DAYS = 14;
const MAX_PROPOSALS = 5;

/** Category C1 - Patient administration and scheduling. */
export class SchedulingService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  private isBooked(slotId: Id): boolean {
    return this.ctx.db.appointments.find((a) => a.slotId === slotId && a.status === "booked").length > 0;
  }

  /** C1-F2 Search available slots: future, not booked, matching the filters, ordered by time. */
  searchSlots(q: SlotQuery): Slot[] {
    const now = this.ctx.now().toISOString();
    return this.ctx.db.slots
      .find((s) =>
        s.start > now &&
        (!q.departmentId || s.departmentId === q.departmentId) &&
        (!q.physicianId || s.physicianId === q.physicianId) &&
        (!q.from || s.start >= q.from) &&
        (!q.to || s.start <= q.to) &&
        !this.isBooked(s.id))
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  /**
   * C1-F3 Book appointment.
   * Node.js runs request handlers on one thread and this method contains no await,
   * so the re-check and the insert are atomic: of two concurrent bookings for the
   * same slot exactly one succeeds (acceptance criterion of C1-F3).
   */
  book(user: User, req: BookingRequest): Appointment {
    const patientId = user.role === Role.Patient ? user.patientId : req.patientId;
    if (!patientId || !this.ctx.db.patients.get(patientId)) throw new DomainError(422, "A valid patient is required.");
    if (user.role === Role.Patient && req.type === "urgent") {
      throw new DomainError(403, "Urgent appointments can only be booked by hospital staff.");
    }
    if (![Role.Patient, Role.Admin, Role.Physician].includes(user.role)) throw new DomainError(403, "Your role cannot book appointments.");
    const slot = this.ctx.db.slots.get(req.slotId);
    if (!slot) throw new DomainError(404, "Slot not found.");
    if (slot.start <= this.ctx.now().toISOString()) throw new DomainError(422, "The slot is in the past.");

    if (this.isBooked(slot.id)) {
      const alternatives = this.searchSlots({ departmentId: slot.departmentId }).slice(0, 3);
      throw new DomainError(409, "This slot is no longer available.", { alternatives });
    }
    const now = this.ctx.now().toISOString();
    const open = this.ctx.db.appointments.find((a) =>
      a.patientId === patientId && a.departmentId === slot.departmentId && a.status === "booked" && a.start > now);
    if (open.length >= MAX_OPEN_BOOKINGS_PER_DEPARTMENT) {
      throw new DomainError(422, `A patient can hold at most ${MAX_OPEN_BOOKINGS_PER_DEPARTMENT} open bookings per department.`);
    }

    const appointment = this.ctx.db.appointments.insert({
      id: this.ctx.newId(), slotId: slot.id, patientId, physicianId: slot.physicianId,
      departmentId: slot.departmentId, room: slot.room, start: slot.start,
      durationMinutes: slot.durationMinutes, type: req.type, status: "booked",
      comment: req.comment?.slice(0, 500), bookedBy: user.id,
    });
    this.audit.log(user, "write", "appointment", patientId);
    const physician = this.ctx.db.users.get(slot.physicianId);
    this.notifications.notifyPatient(patientId, "Appointment confirmed",
      `${formatDateTime(slot.start)} with ${physician?.displayName ?? "your physician"}, room ${slot.room}. You will get a reminder 24 h before.`);
    return appointment;
  }

  listAppointments(user: User): Appointment[] {
    const all = this.ctx.db.appointments.find((a) => a.status === "booked");
    const mine = user.role === Role.Patient
      ? all.filter((a) => a.patientId === user.patientId)
      : user.role === Role.Physician
        ? all.filter((a) => a.physicianId === user.id || user.departmentIds.includes(a.departmentId))
        : user.role === Role.Admin ? all : [];
    return mine.sort((a, b) => a.start.localeCompare(b.start));
  }

  /** C1-F4 Cancel: patients up to 24 h before the start, staff at any time. */
  cancel(user: User, appointmentId: Id): Appointment {
    const a = this.ctx.db.appointments.get(appointmentId);
    if (!a || a.status !== "booked") throw new DomainError(404, "Appointment not found.");
    if (user.role === Role.Patient) {
      if (a.patientId !== user.patientId) throw new DomainError(404, "Appointment not found.");
      const hoursLeft = (new Date(a.start).getTime() - this.ctx.now().getTime()) / HOUR;
      if (hoursLeft < PATIENT_CANCEL_LIMIT_HOURS) {
        throw new DomainError(422, "Appointments can be cancelled online up to 24 hours before. Please call the department.");
      }
    } else if (![Role.Admin, Role.Physician].includes(user.role)) {
      throw new DomainError(403, "Your role cannot cancel appointments.");
    }
    const cancelled = this.ctx.db.appointments.update({ ...a, status: "cancelled" });
    this.audit.log(user, "write", "appointment-cancel", a.patientId);
    this.notifications.notifyPatient(a.patientId, "Appointment cancelled", `Your appointment on ${formatDateTime(a.start)} was cancelled.`);
    return cancelled;
  }

  /** C1-F4 Reschedule: books the new slot first, then cancels the old appointment. */
  reschedule(user: User, appointmentId: Id, newSlotId: Id): Appointment {
    const old = this.ctx.db.appointments.get(appointmentId);
    if (!old || old.status !== "booked" || (user.role === Role.Patient && old.patientId !== user.patientId)) {
      throw new DomainError(404, "Appointment not found.");
    }
    // Check the cancellation rule before booking, so a failed reschedule changes nothing.
    if (user.role === Role.Patient && (new Date(old.start).getTime() - this.ctx.now().getTime()) / HOUR < PATIENT_CANCEL_LIMIT_HOURS) {
      throw new DomainError(422, "Appointments can be changed online up to 24 hours before. Please call the department.");
    }
    this.ctx.db.appointments.update({ ...old, status: "cancelled" }); // free the patient's booking quota
    try {
      const fresh = this.book(user, { slotId: newSlotId, patientId: old.patientId, type: old.type, comment: old.comment });
      return fresh;
    } catch (e) {
      this.ctx.db.appointments.update(old); // roll back
      throw e;
    }
  }

  /** Reminders for appointments starting within the next 24 h (C3-F3). Called periodically; sends each reminder once. */
  sendDueReminders(sent: Set<Id>): number {
    const now = this.ctx.now().getTime();
    let count = 0;
    for (const a of this.ctx.db.appointments.find((x) => x.status === "booked")) {
      const t = new Date(a.start).getTime();
      if (t > now && t - now <= 24 * HOUR && !sent.has(a.id)) {
        this.notifications.notifyPatient(a.patientId, "Appointment reminder", `Tomorrow or today: ${formatDateTime(a.start)}, room ${a.room}.`);
        sent.add(a.id);
        count++;
      }
    }
    return count;
  }

  /** C1-F7 Bed overview of a ward with the occupying patient's name (staff only). */
  wardBeds(wardId: Id): (Bed & { patientName?: string })[] {
    return this.ctx.db.beds
      .find((b) => b.wardId === wardId)
      .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
      .map((b) => {
        const c = b.caseId ? this.ctx.db.cases.get(b.caseId) : undefined;
        return { ...b, patientName: c ? this.ctx.db.patients.get(c.patientId)?.name : undefined };
      });
  }

  /** C1-F5 Request operation (physicians only). */
  requestOperation(user: User, req: OperationRequest): Operation {
    if (user.role !== Role.Physician) throw new DomainError(403, "Only physicians can request operations.");
    const c = this.ctx.db.cases.get(req.caseId);
    if (!c) throw new DomainError(404, "Case not found.");
    if (!req.procedure?.trim()) throw new DomainError(422, "Procedure is required.");
    if (!(req.durationMinutes > 0 && req.durationMinutes <= 12 * 60)) throw new DomainError(422, "Duration must be between 1 and 720 minutes.");
    for (const staffId of [req.surgeonId, req.anaesthetistId]) {
      if (this.ctx.db.users.get(staffId)?.role !== Role.Physician) throw new DomainError(422, "Surgeon and anaesthetist must be physicians.");
    }
    const op = this.ctx.db.operations.insert({
      id: this.ctx.newId(), caseId: c.id, patientId: c.patientId, procedure: req.procedure.trim(),
      urgency: req.urgency, durationMinutes: req.durationMinutes, requiredEquipment: req.requiredEquipment ?? [],
      surgeonId: req.surgeonId, anaesthetistId: req.anaesthetistId, requestedBy: user.id, status: "requested",
    });
    this.audit.log(user, "write", "operation-request", c.patientId);
    return op;
  }

  listOperations(): Operation[] {
    return this.ctx.db.operations.all().sort((a, b) => (a.plannedStart ?? "~").localeCompare(b.plannedStart ?? "~"));
  }

  /** True if the candidate interval collides with any scheduled operation using the same room or the same staff, or with a staff appointment. */
  private hasConflict(op: Operation, roomId: Id, start: Date): boolean {
    const scheduled = this.ctx.db.operations.find((o) => o.status === "scheduled" && o.id !== op.id && !!o.plannedStart);
    for (const o of scheduled) {
      if (!overlaps(start, op.durationMinutes, new Date(o.plannedStart!), o.durationMinutes)) continue;
      if (o.roomId === roomId) return true;
      const staff = [o.surgeonId, o.anaesthetistId];
      if (staff.includes(op.surgeonId) || staff.includes(op.anaesthetistId)) return true;
    }
    const appointments = this.ctx.db.appointments.find((a) =>
      a.status === "booked" && (a.physicianId === op.surgeonId || a.physicianId === op.anaesthetistId));
    return appointments.some((a) => overlaps(start, op.durationMinutes, new Date(a.start), a.durationMinutes));
  }

  /** C1-F6 step 1: proposes up to 5 OR slots where room, equipment, surgeon and anaesthetist are free. */
  proposeOrSlots(operationId: Id): OrProposal[] {
    const op = this.ctx.db.operations.get(operationId);
    if (!op) throw new DomainError(404, "Operation not found.");
    const rooms = this.ctx.db.operatingRooms.find((r) => op.requiredEquipment.every((e) => r.equipment.includes(e)));
    const proposals: OrProposal[] = [];
    const day = new Date(this.ctx.now());
    day.setHours(0, 0, 0, 0);
    for (let d = 1; d <= OR_SEARCH_DAYS && proposals.length < MAX_PROPOSALS; d++) {
      const date = new Date(day.getTime() + d * 24 * HOUR);
      if (date.getDay() === 0 || date.getDay() === 6) continue; // elective operations on weekdays
      for (let m = OR_DAY_START_HOUR * 60; m + op.durationMinutes <= OR_DAY_END_HOUR * 60 && proposals.length < MAX_PROPOSALS; m += OR_STEP_MINUTES) {
        const start = new Date(date.getTime() + m * MINUTE);
        for (const room of rooms) {
          if (proposals.length >= MAX_PROPOSALS) break;
          if (!this.hasConflict(op, room.id, start)) {
            proposals.push({ roomId: room.id, roomName: room.name, start: start.toISOString() });
            break; // one room per start time keeps proposals spread over time
          }
        }
      }
    }
    return proposals;
  }

  /** C1-F6 step 2: the scheduler confirms a slot. The conflict check is repeated at commit time. */
  scheduleOperation(user: User, operationId: Id, roomId: Id, start: string): Operation {
    if (user.role !== Role.Admin) throw new DomainError(403, "Only the scheduling office can confirm OR slots.");
    const op = this.ctx.db.operations.get(operationId);
    if (!op) throw new DomainError(404, "Operation not found.");
    const room = this.ctx.db.operatingRooms.get(roomId);
    if (!room) throw new DomainError(404, "Operating room not found.");
    if (!op.requiredEquipment.every((e) => room.equipment.includes(e))) throw new DomainError(422, "The room lacks required equipment.");
    const startDate = new Date(start);
    if (Number.isNaN(startDate.getTime()) || startDate <= this.ctx.now()) throw new DomainError(422, "Start must be a future date-time.");
    if (this.hasConflict(op, roomId, startDate)) throw new DomainError(409, "Room or team is no longer available at this time.");
    const scheduled = this.ctx.db.operations.update({ ...op, status: "scheduled", roomId, plannedStart: startDate.toISOString() });
    this.audit.log(user, "write", "operation-schedule", op.patientId);
    const c = this.ctx.db.cases.get(op.caseId);
    const text = `${op.procedure} on ${formatDateTime(scheduled.plannedStart!)} in ${room.name}.`;
    this.notifications.notify(op.requestedBy, "Operation scheduled", text);
    if (c) this.notifications.notifyDepartment(c.departmentId, [Role.Nurse], "Operation scheduled", text);
    this.notifications.notify(op.anaesthetistId, "Operation scheduled (anaesthesia)", text);
    this.notifications.notifyPatient(op.patientId, "Operation date", text);
    return scheduled;
  }
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
}
