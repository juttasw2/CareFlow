import { formatTime, nextShift, shiftAt, SHIFT_LABEL, type Shift } from "../../../shared/time";
import type { CheckInDto, ShiftStatusDto } from "../../../shared/types";
import { DomainError, type Actor, type ShiftCheckIn } from "../model";
import { addMs, MINUTE, type ServiceContext } from "./context";

/** Check-in for the next shift opens this long before it starts (the day nurse arrives early for the handover). */
export const CHECK_IN_BEFORE_MIN = 60;

/**
 * Shift check-in. Doctors check in for the ward so escalations reach the doctor on duty (C2-F4, C4-F2);
 * nurses check in so the handover knows the outgoing and the incoming nurse (C3-F2, C3-F3).
 */
export class ShiftService {
  constructor(private readonly ctx: ServiceContext, private readonly onDoctorCheckIn: (doctorId: string, shiftKey: string) => void = () => {}) {}

  current(at = this.ctx.clock.now()): Shift {
    return shiftAt(at);
  }

  checkIn(actor: Actor, which: "current" | "next"): CheckInDto {
    if (actor.role === "admin") throw new DomainError(403, "Administrators do not work in shifts.");
    const now = this.ctx.clock.now();
    const current = shiftAt(now);
    const shift = which === "next" ? nextShift(current) : current;
    if (which === "next" && now.getTime() < new Date(shift.start).getTime() - CHECK_IN_BEFORE_MIN * MINUTE) {
      throw new DomainError(409, `Check-in for the ${SHIFT_LABEL[shift.name].toLowerCase()} opens at ${formatTime(addMs(shift.start, -CHECK_IN_BEFORE_MIN * MINUTE))}.`);
    }
    const c: ShiftCheckIn = {
      id: this.ctx.newId(), userId: actor.id, wardId: this.ctx.ward().id, shiftKey: shift.key, role: actor.role, checkedInAt: now.toISOString(),
    };
    this.ctx.store.checkIns.insert(c);
    const stored = this.ctx.store.checkIns.forShift(c.wardId, shift.key).find((x) => x.userId === actor.id)!;
    if (actor.role === "doctor") this.onDoctorCheckIn(actor.id, shift.key);
    this.ctx.events.emit("changed", ["shift", "ward"]);
    return this.dto(stored);
  }

  /** The doctor who checked in last for the shift (C2-F4: the doctor on duty). */
  doctorOnDuty(shiftKey: string): ShiftCheckIn | undefined {
    const doctors = this.ctx.store.checkIns.forShift(this.ctx.ward().id, shiftKey).filter((c) => c.role === "doctor");
    return doctors[doctors.length - 1];
  }

  nurses(shiftKey: string): ShiftCheckIn[] {
    return this.ctx.store.checkIns.forShift(this.ctx.ward().id, shiftKey).filter((c) => c.role === "nurse" || c.role === "head_nurse");
  }

  isCheckedIn(userId: string, shiftKey: string): boolean {
    return this.ctx.store.checkIns.forUser(userId, [shiftKey]).length > 0;
  }

  status(actor: Actor): ShiftStatusDto {
    const now = this.ctx.clock.now();
    const current = shiftAt(now);
    const next = nextShift(current);
    const doctor = this.doctorOnDuty(current.key);
    return {
      now: now.toISOString(), current, next,
      doctorOnDuty: doctor ? this.dto(doctor) : null,
      nursesOnDuty: this.nurses(current.key).map((c) => this.dto(c)),
      myCheckIns: this.ctx.store.checkIns.forUser(actor.id, [current.key, next.key]).map((c) => c.shiftKey),
      nextCheckInOpensAt: addMs(next.start, -CHECK_IN_BEFORE_MIN * MINUTE),
    };
  }

  dto(c: ShiftCheckIn): CheckInDto {
    const u = this.ctx.store.users.byId(c.userId);
    return { userId: c.userId, name: u?.displayName ?? "Unknown user", role: c.role, shiftKey: c.shiftKey, checkedInAt: c.checkedInAt };
  }
}
