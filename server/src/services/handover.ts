import {
  HANDOVER_AVAILABLE_BEFORE_END_MIN, HANDOVER_CONFIRM_WITHIN_MIN, nextShift, previousShift, shiftAt, shiftFromKey, SHIFT_LABEL, type Shift,
} from "../../../shared/time";
import type { HandoverDto, HandoverItemDto, OverdueItemDto, TrendDirection } from "../../../shared/types";
import { DomainError, type Actor, type Handover, type HandoverItem } from "../model";
import { addMs, MINUTE, type ServiceContext } from "./context";
import { alarmDto, nameResolver, noteDto, observationDto, patientDisplayName, patientSummary, scoreDto } from "./dto";
import type { ShiftService } from "./shifts";

export const MAX_REMARK = 500;

/**
 * C3-F1 Generate handover summary, C3-F2 Add handover remark, C3-F3 Confirm handover.
 * A handover goes from one shift to the next and has one item per admission.
 */
export class HandoverService {
  constructor(private readonly ctx: ServiceContext, private readonly shifts: ShiftService) {}

  /** The handover that matters now: the current shift's from 30 minutes before its end, otherwise the one into the current shift. */
  relevantFromShift(now = this.ctx.clock.now()): Shift {
    const s = shiftAt(now);
    return now.getTime() >= new Date(s.end).getTime() - HANDOVER_AVAILABLE_BEFORE_END_MIN * MINUTE ? s : previousShift(s);
  }

  /** Creates the handover of a shift (if due) and adds items for patients admitted since. */
  ensure(from: Shift): Handover | undefined {
    const now = this.ctx.clock.now();
    if (now.getTime() < new Date(from.end).getTime() - HANDOVER_AVAILABLE_BEFORE_END_MIN * MINUTE) return undefined;
    const ward = this.ctx.ward();
    const store = this.ctx.store;
    return store.tx(() => {
      let h = store.handovers.byFromShift(ward.id, from.key);
      const created = !h;
      if (!h) {
        h = { id: this.ctx.newId(), wardId: ward.id, fromShift: from.key, toShift: nextShift(from).key, createdAt: now.toISOString(), completedAt: null };
        store.handovers.insert(h);
      }
      if (h.completedAt) return h;
      const existing = new Set(store.handoverItems.forHandover(h.id).map((i) => i.admissionId));
      const outgoing = this.shifts.nurses(from.key)[0]?.userId ?? null;
      let added = 0;
      for (const adm of store.admissions.active(ward.id)) {
        if (existing.has(adm.id) || adm.admittedAt >= nextShift(from).start) continue;
        store.handoverItems.insert({
          id: this.ctx.newId(), handoverId: h.id, admissionId: adm.id, outgoingNurse: outgoing, remark: "", remarkBy: null, remarkAt: null,
          confirmedBy: null, confirmedAt: null, flaggedAt: null,
        });
        added++;
      }
      if (created || added) this.ctx.events.emit("changed", ["handover"]);
      return h;
    });
  }

  /** Run by the scheduler: generates the summary 30 minutes before the end of the shift. */
  generateDue() {
    this.ensure(this.relevantFromShift());
  }

  get(actor: Actor, bed?: number): HandoverDto {
    const now = this.ctx.clock.now();
    const from = this.relevantFromShift(now);
    const to = nextShift(from);
    const h = this.ensure(from)!;
    const items = this.visibleItems(h);
    const outgoingId = this.shifts.nurses(from.key)[0]?.userId ?? null;
    const name = nameResolver(this.ctx);
    const remarkAllowed = this.shifts.isCheckedIn(actor.id, from.key);
    const confirmAllowed = this.shifts.isCheckedIn(actor.id, to.key);
    const dtos = items.map((i) => this.itemDto(i, from, now, name)).sort(HandoverService.order);
    const filtered = bed ? dtos.filter((d) => d.bed === bed) : dtos;
    let hint: string | null = null;
    if (!remarkAllowed && !confirmAllowed) {
      hint = `Check in for the ${SHIFT_LABEL[from.name].toLowerCase()} to add remarks, or for the ${SHIFT_LABEL[to.name].toLowerCase()} to confirm the takeover.`;
    }
    const current = shiftAt(now);
    return {
      status: h.completedAt ? "completed" : "open", id: h.id, fromShift: from, toShift: to,
      availableAt: addMs(from.end, -HANDOVER_AVAILABLE_BEFORE_END_MIN * MINUTE),
      nextAvailableAt: addMs(from.key === current.key ? nextShift(current).end : current.end, -HANDOVER_AVAILABLE_BEFORE_END_MIN * MINUTE),
      confirmBy: addMs(to.start, HANDOVER_CONFIRM_WITHIN_MIN * MINUTE),
      outgoingNurse: name(outgoingId),
      items: filtered,
      confirmed: dtos.filter((d) => d.confirmedAt).length,
      total: dtos.length,
      canRemark: remarkAllowed && !h.completedAt,
      canConfirm: confirmAllowed && !h.completedAt,
      hint,
    };
  }

  /** Items without those of patients discharged before the takeover. */
  private visibleItems(h: Handover): HandoverItem[] {
    return this.ctx.store.handoverItems.forHandover(h.id).filter((i) => {
      if (i.confirmedAt) return true;
      return !this.ctx.store.admissions.byId(i.admissionId)?.dischargedAt;
    });
  }

  static order(a: HandoverItemDto, b: HandoverItemDto): number {
    const sa = a.currentScore?.status === "complete" ? a.currentScore.total! : -1;
    const sb = b.currentScore?.status === "complete" ? b.currentScore.total! : -1;
    return sb - sa || a.bed - b.bed;
  }

  private itemDto(i: HandoverItem, from: Shift, now: Date, name: (id: string | null) => string | null): HandoverItemDto {
    const store = this.ctx.store;
    const adm = store.admissions.byId(i.admissionId)!;
    const patient = store.patients.byId(adm.patientId)!;
    const start = from.start;
    const end = now.toISOString() < from.end ? now.toISOString() : from.end;
    const scores = store.scores.range(adm.id, start, end);
    const complete = scores.filter((s) => s.status === "complete" && s.total !== null);
    const latest = store.scores.latest(adm.id);
    const startScore = complete[0]?.total ?? null;
    const current = latest?.status === "complete" ? latest.total : null;
    let trend: TrendDirection = "unknown";
    if (startScore !== null && current !== null) trend = current - startScore >= 2 ? "rising" : startScore - current >= 2 ? "declining" : "stable";

    const allObs = store.observations.forAdmission(adm.id).slice().reverse(); // oldest first
    const changes = allObs.filter((o, idx) => {
      if (o.recordedAt < start || o.recordedAt > end) return false;
      const prev = allObs[idx - 1];
      return !prev || prev.consciousness !== o.consciousness || prev.supplementalOxygen !== o.supplementalOxygen;
    });
    return {
      id: i.id, admissionId: adm.id, bed: adm.bed, patient: patientSummary(patient, now),
      currentScore: scoreDto(latest),
      highestScore: complete.length ? Math.max(...complete.map((s) => s.total!)) : null,
      startScore, trend,
      alarms: store.alarms.activeDuring(adm.id, start, end).map((a) => alarmDto(this.ctx, a, name, adm, patient)),
      observationChanges: changes.reverse().map((o) => observationDto(o, name)),
      notes: store.notes.forAdmission(adm.id).filter((n) => n.createdAt >= start && n.createdAt <= end).map((n) => noteDto(this.ctx, n)),
      remark: i.remark, remarkBy: name(i.remarkBy), remarkAt: i.remarkAt,
      confirmedAt: i.confirmedAt, confirmedBy: name(i.confirmedBy), outgoingNurse: name(i.outgoingNurse),
      overdue: !!i.flaggedAt && !i.confirmedAt,
    };
  }

  /** C3-F2: the outgoing nurse adds a remark of at most 500 characters. */
  remark(actor: Actor, itemId: string, textRaw: unknown): HandoverItemDto {
    const text = typeof textRaw === "string" ? textRaw.trim() : "";
    if ([...text].length > MAX_REMARK) throw new DomainError(422, `A remark can have at most ${MAX_REMARK} characters.`);
    const { item, handover } = this.loadItem(itemId);
    const from = shiftFromKey(handover.fromShift);
    if (!this.shifts.isCheckedIn(actor.id, from.key)) throw new DomainError(403, `Only the nurse of the ${SHIFT_LABEL[from.name].toLowerCase()} adds remarks.`, "not-outgoing");
    if (item.confirmedAt) throw new DomainError(409, "This patient has already been taken over.");
    const now = this.ctx.clock.now();
    this.ctx.store.handoverItems.setRemark(item.id, text, actor.id, now.toISOString());
    this.ctx.events.emit("changed", ["handover"]);
    return this.itemDto({ ...item, remark: text, remarkBy: actor.id, remarkAt: now.toISOString() }, from, now, nameResolver(this.ctx));
  }

  /** C3-F3: the incoming nurse confirms each item; who handed over to whom and when is stored. */
  confirm(actor: Actor, itemId: string): HandoverItemDto {
    const { item, handover } = this.loadItem(itemId);
    const to = shiftFromKey(handover.toShift);
    if (!this.shifts.isCheckedIn(actor.id, to.key)) {
      throw new DomainError(403, `Only a nurse checked in for the ${SHIFT_LABEL[to.name].toLowerCase()} can confirm the takeover.`, "not-incoming");
    }
    if (item.confirmedAt) throw new DomainError(409, "This patient has already been taken over.");
    const now = this.ctx.clock.now();
    const nowIso = now.toISOString();
    this.ctx.store.tx(() => {
      const outgoing = item.outgoingNurse ?? this.shifts.nurses(handover.fromShift)[0]?.userId ?? null;
      this.ctx.store.handoverItems.confirm(item.id, actor.id, nowIso);
      if (outgoing && !item.outgoingNurse) this.ctx.store.handoverItems.setOutgoing(item.id, outgoing);
      const open = this.visibleItems(handover).filter((i) => i.id !== item.id && !i.confirmedAt);
      if (open.length === 0) this.ctx.store.handovers.complete(handover.id, nowIso);
    });
    this.ctx.events.emit("changed", ["handover"]);
    const from = shiftFromKey(handover.fromShift);
    return this.itemDto({ ...item, confirmedAt: nowIso, confirmedBy: actor.id }, from, now, nameResolver(this.ctx));
  }

  /** Run by the scheduler: items not confirmed 30 minutes after the shift started go to the head nurse's list. */
  flagOverdue(): number {
    const now = this.ctx.clock.now();
    let n = 0;
    for (const h of this.ctx.store.handovers.all()) {
      if (h.completedAt) continue;
      const due = new Date(shiftFromKey(h.toShift).start).getTime() + HANDOVER_CONFIRM_WITHIN_MIN * MINUTE;
      if (now.getTime() < due) continue;
      for (const i of this.visibleItems(h)) {
        if (!i.confirmedAt && !i.flaggedAt) {
          this.ctx.store.handoverItems.flag(i.id, now.toISOString());
          n++;
        }
      }
    }
    if (n) this.ctx.events.emit("changed", ["handover", "report"]);
    return n;
  }

  /** The head nurse's list of handover items not confirmed in time (C3-F3). */
  overdue(): OverdueItemDto[] {
    const name = nameResolver(this.ctx);
    return this.ctx.store.handoverItems.unconfirmedFlagged().flatMap((i) => {
      const adm = this.ctx.store.admissions.byId(i.admissionId)!;
      if (adm.dischargedAt) return [];
      const h = this.ctx.store.handovers.byId(i.handoverId)!;
      return [{
        itemId: i.id, bed: adm.bed, patientName: patientDisplayName(this.ctx.store.patients.byId(adm.patientId)!), shiftKey: h.toShift,
        outgoingNurse: name(i.outgoingNurse), dueAt: addMs(shiftFromKey(h.toShift).start, HANDOVER_CONFIRM_WITHIN_MIN * MINUTE),
      }];
    }).sort((a, b) => a.bed - b.bed);
  }

  private loadItem(id: string): { item: HandoverItem; handover: Handover } {
    const item = this.ctx.store.handoverItems.byId(id);
    if (!item) throw new DomainError(404, "Handover item not found.");
    return { item, handover: this.ctx.store.handovers.byId(item.handoverId)! };
  }
}
