import { alarmLevel, formatValue, PARAMETER_INFO } from "../../../shared/news2";
import { shiftAt } from "../../../shared/time";
import type { AlarmDto, AlarmPriority } from "../../../shared/types";
import { DomainError, type Actor, type Admission, type Alarm, type News2Score } from "../model";
import { MINUTE, type ServiceContext } from "./context";
import { alarmDto, ESCALATION_MINUTES, nameResolver } from "./dto";
import type { ShiftService } from "./shifts";

export const MAX_NOTE_LENGTH = 1000;

/**
 * C2-F2 to C2-F5: raise, acknowledge, escalate and close alarms (state machine, A1 Figure 4).
 *
 *   raised ──acknowledge──▶ acknowledged ──close with note──▶ closed
 *     │                          │
 *     └──10 min (medium) or ─────┴─(priority raised to high)──▶ escalated ──close with note──▶ closed
 *        immediately (high)
 *
 * A nurse may still acknowledge an escalated alarm; it stays escalated until closed.
 */
export class AlarmService {
  constructor(private readonly ctx: ServiceContext, private readonly shifts: ShiftService) {}

  /** Called for every new or confirmed NEWS2 score of an admission (C2-F2). */
  onScore(admission: Admission, score: News2Score) {
    const level = alarmLevel(score);
    if (level === null) return; // incomplete score: no alarm, the dashboard shows "values missing"
    if (level === 0) {
      if (admission.alarmSuppressedLevel !== 0) this.ctx.store.admissions.setSuppressedLevel(admission.id, 0);
      return;
    }
    const now = this.ctx.clock.now();
    const open = this.ctx.store.alarms.openFor(admission.id);
    if (open) {
      if (level === 2 && open.priority === "medium") {
        open.priority = "high";
        open.priorityRaisedAt = now.toISOString();
        if (!open.escalatedAt) this.escalate(open, now);
        this.ctx.store.alarms.update(open);
        this.emit("priority", open, admission);
      }
      return;
    }
    // After an alarm was closed above the threshold, only a higher risk raises a new one.
    if (level <= admission.alarmSuppressedLevel) return;

    const priority: AlarmPriority = level === 2 ? "high" : "medium";
    const alarm: Alarm = {
      id: this.ctx.newId(), admissionId: admission.id, scoreId: score.id, priority, state: "raised",
      raisedAt: now.toISOString(), triggerTotal: score.total ?? 0, triggerRedScore: score.redScore,
      triggerSummary: AlarmService.summary(score),
      priorityRaisedAt: null, acknowledgedAt: null, acknowledgedBy: null, escalatedAt: null, escalatedTo: null,
      closedAt: null, closedBy: null, closingNote: null,
    };
    if (priority === "high") this.escalate(alarm, now); // C2-F4: high priority is escalated immediately
    this.ctx.store.alarms.insert(alarm);
    this.emit("raised", alarm, admission);
    if (alarm.escalatedAt) this.emit("escalated", alarm, admission);
  }

  /** "SpO₂ 92 (2), RR 23 (2), HR 112 (2)": the parameters that scored, highest first. */
  static summary(score: News2Score): string {
    return score.parameters
      .filter((p) => (p.points ?? 0) > 0)
      .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
      .map((p) => (p.parameter === "supplementalOxygen" ? `Oxygen (${p.points})` : `${PARAMETER_INFO[p.parameter].short} ${formatValue(p)} (${p.points})`))
      .join(", ");
  }

  /** C2-F3: stores who acknowledged and when; stops the escalation timer. */
  acknowledge(actor: Actor, alarmId: string): AlarmDto {
    return this.ctx.store.tx(() => {
      const a = this.load(alarmId);
      if (a.state === "closed") throw new DomainError(409, "This alarm is already closed.");
      if (a.acknowledgedAt) throw new DomainError(409, "This alarm has already been acknowledged.");
      a.acknowledgedAt = this.ctx.clock.now().toISOString();
      a.acknowledgedBy = actor.id;
      if (a.state === "raised") a.state = "acknowledged";
      this.ctx.store.alarms.update(a);
      this.ctx.events.emit("changed", ["ward", "alarms", `admission:${a.admissionId}`]);
      return alarmDto(this.ctx, a);
    });
  }

  /** C2-F5: a nurse or doctor closes an acknowledged or escalated alarm with a mandatory note. */
  close(actor: Actor, alarmId: string, noteRaw: string): AlarmDto {
    const note = (noteRaw ?? "").trim();
    if (!note) throw new DomainError(422, "Describe the actions taken. A note is required to close an alarm.");
    if (note.length > MAX_NOTE_LENGTH) throw new DomainError(422, `The note can have at most ${MAX_NOTE_LENGTH} characters.`);
    return this.ctx.store.tx(() => {
      const a = this.load(alarmId);
      if (a.state === "closed") throw new DomainError(409, "This alarm is already closed.");
      if (a.state === "raised") throw new DomainError(409, "Acknowledge the alarm before closing it.");
      a.state = "closed";
      a.closedAt = this.ctx.clock.now().toISOString();
      a.closedBy = actor.id;
      a.closingNote = note;
      this.ctx.store.alarms.update(a);
      const latest = this.ctx.store.scores.latest(a.admissionId);
      const level = (latest && alarmLevel(latest)) ?? (a.priority === "high" ? 2 : 1);
      this.ctx.store.admissions.setSuppressedLevel(a.admissionId, level);
      this.ctx.events.emit("changed", ["ward", "alarms", `admission:${a.admissionId}`, "handover"]);
      return alarmDto(this.ctx, a);
    });
  }

  /** C2-F4: escalates medium alarms that nobody acknowledged within 10 minutes. Run by the scheduler every 30 s. */
  escalateDue(): number {
    const now = this.ctx.clock.now();
    let n = 0;
    for (const a of this.ctx.store.alarms.open()) {
      if (a.state !== "raised" || a.escalatedAt) continue;
      if (new Date(a.raisedAt).getTime() + ESCALATION_MINUTES * MINUTE > now.getTime()) continue;
      this.escalate(a, now);
      this.ctx.store.alarms.update(a);
      const adm = this.ctx.store.admissions.byId(a.admissionId)!;
      this.emit("escalated", a, adm);
      n++;
    }
    return n;
  }

  /** When a doctor checks in, open escalations without a doctor are routed to them. */
  routeUnassigned(doctorId: string, shiftKey: string) {
    const now = this.ctx.clock.now();
    if (shiftAt(now).key !== shiftKey) return;
    for (const a of this.ctx.store.alarms.open()) {
      if (a.state === "escalated" && !a.escalatedTo) {
        a.escalatedTo = doctorId;
        this.ctx.store.alarms.update(a);
        const adm = this.ctx.store.admissions.byId(a.admissionId)!;
        this.emit("escalated", a, adm);
      }
    }
  }

  private escalate(a: Alarm, now: Date) {
    const doctor = this.shifts.doctorOnDuty(shiftAt(now).key);
    a.state = "escalated";
    a.escalatedAt = now.toISOString();
    a.escalatedTo = doctor?.userId ?? null;
  }

  private load(id: string): Alarm {
    const a = this.ctx.store.alarms.byId(id);
    if (!a) throw new DomainError(404, "Alarm not found.");
    return a;
  }

  private emit(kind: "raised" | "escalated" | "priority", a: Alarm, adm: Admission) {
    this.ctx.events.emit("alarm", { kind, alarmId: a.id, admissionId: a.admissionId, bed: adm.bed, priority: a.priority });
    this.ctx.events.emit("changed", ["ward", "alarms", `admission:${a.admissionId}`]);
  }

  /** Open alarms and the alarms closed in the current shift. */
  list(scope: "open" | "shift" | "mine", actor?: Actor): AlarmDto[] {
    const name = nameResolver(this.ctx);
    const now = this.ctx.clock.now();
    let alarms: Alarm[];
    if (scope === "mine" && actor) {
      alarms = this.ctx.store.alarms.escalatedTo(actor.id).filter((a) => a.state !== "closed" || new Date(a.closedAt!).getTime() > now.getTime() - 12 * 60 * MINUTE);
    } else if (scope === "shift") {
      const s = shiftAt(now);
      alarms = [...this.ctx.store.alarms.open(), ...this.ctx.store.alarms.raisedBetween(s.start, now.toISOString()).filter((a) => a.state === "closed")];
      const closedEarlier = this.ctx.store.alarms.raisedBetween(new Date(new Date(s.start).getTime() - 24 * 60 * MINUTE).toISOString(), s.start)
        .filter((a) => a.state === "closed" && a.closedAt! >= s.start);
      alarms.push(...closedEarlier);
    } else {
      alarms = this.ctx.store.alarms.open();
    }
    const seen = new Set<string>();
    return alarms
      .filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)))
      .map((a) => alarmDto(this.ctx, a, name))
      .sort(AlarmService.order);
  }

  /** Escalated first, then raised, acknowledged, closed; within a group the newest first. */
  static order(a: AlarmDto, b: AlarmDto): number {
    const rank = { escalated: 0, raised: 1, acknowledged: 2, closed: 3 } as const;
    return rank[a.state] - rank[b.state] || (a.priority === b.priority ? 0 : a.priority === "high" ? -1 : 1) || b.raisedAt.localeCompare(a.raisedAt);
  }
}
