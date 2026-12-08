import { HANDOVER_CONFIRM_WITHIN_MIN, shiftFromKey, wardParts, isoDate, weekRange } from "../../../shared/time";
import type { ReportDto } from "../../../shared/types";
import { DomainError, type Alarm } from "../model";
import { MINUTE, type ServiceContext } from "./context";
import { toCsv } from "./csv";
import { alarmDto, nameResolver } from "./dto";
import type { HandoverService } from "./handover";

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const minutesBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / MINUTE;
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const localDate = (t: string) => isoDate(wardParts(new Date(t)));

/**
 * C3-F4 Ward report: alarms by priority, median and maximum time until acknowledgement,
 * escalations, and the share of handover items confirmed in time; downloadable as CSV.
 */
export class ReportService {
  constructor(private readonly ctx: ServiceContext, private readonly handover: HandoverService) {}

  week(week: string): ReportDto {
    let range: ReturnType<typeof weekRange>;
    try {
      range = weekRange(week);
    } catch {
      throw new DomainError(422, "Choose a week like 2026-W49.");
    }
    const from = range.start.toISOString();
    const to = range.end.toISOString();
    const alarms = this.ctx.store.alarms.raisedBetween(from, to);
    const ack = ReportService.ackMinutes(alarms);
    const items = this.handoverItems(from, to);
    const inTime = items.filter((i) => i.inTime).length;
    const name = nameResolver(this.ctx);

    return {
      week, from, to,
      alarms: { total: alarms.length, medium: alarms.filter((a) => a.priority === "medium").length, high: alarms.filter((a) => a.priority === "high").length },
      acknowledgement: { count: ack.length, medianMinutes: round1(median(ack)), maxMinutes: round1(ack.length ? Math.max(...ack) : null), within10: ack.filter((m) => m <= 10).length },
      escalations: alarms.filter((a) => a.escalatedAt).length,
      handover: { items: items.length, confirmedInTime: inTime, share: items.length ? inTime / items.length : null },
      perDay: range.days.map((date) => {
        const day = alarms.filter((a) => localDate(a.raisedAt) === date);
        return { date, medium: day.filter((a) => a.priority === "medium").length, high: day.filter((a) => a.priority === "high").length, escalations: day.filter((a) => a.escalatedAt).length };
      }),
      alarmList: alarms.map((a) => alarmDto(this.ctx, a, name)).reverse(),
      overdue: this.handover.overdue(),
    };
  }

  /** Minutes from raising to acknowledgement, for acknowledged alarms. */
  static ackMinutes(alarms: Alarm[]): number[] {
    return alarms.filter((a) => a.acknowledgedAt).map((a) => minutesBetween(a.raisedAt, a.acknowledgedAt!));
  }

  /**
   * Handover items of shifts that started in the week; in time = confirmed within 30 minutes of the shift start.
   * Items whose deadline has not passed yet and that are not confirmed are not counted yet.
   */
  private handoverItems(from: string, to: string) {
    const now = this.ctx.clock.now().getTime();
    const handovers = this.ctx.store.handovers.all().filter((h) => {
      const start = shiftFromKey(h.toShift).start;
      return start >= from && start < to;
    });
    return handovers.flatMap((h) => {
      const deadline = new Date(shiftFromKey(h.toShift).start).getTime() + HANDOVER_CONFIRM_WITHIN_MIN * MINUTE;
      return this.ctx.store.handoverItems.forHandover(h.id)
        .filter((i) => i.confirmedAt || (deadline <= now && !this.ctx.store.admissions.byId(i.admissionId)?.dischargedAt))
        .map((i) => ({ date: localDate(shiftFromKey(h.toShift).start), inTime: !!i.confirmedAt && new Date(i.confirmedAt).getTime() <= deadline }));
    });
  }

  /** One row per day and a total row: a tidy table for the evaluation of the pilot. */
  csv(week: string): string {
    const r = this.week(week);
    const alarms = this.ctx.store.alarms.raisedBetween(r.from, r.to);
    const items = this.handoverItems(r.from, r.to);
    const row = (label: string, dayAlarms: Alarm[], dayItems: { inTime: boolean }[]) => {
      const ack = ReportService.ackMinutes(dayAlarms);
      return [
        label, dayAlarms.length, dayAlarms.filter((a) => a.priority === "medium").length, dayAlarms.filter((a) => a.priority === "high").length,
        dayAlarms.filter((a) => a.escalatedAt).length, round1(median(ack)), round1(ack.length ? Math.max(...ack) : null),
        dayItems.length, dayItems.filter((i) => i.inTime).length,
        dayItems.length ? Math.round((dayItems.filter((i) => i.inTime).length / dayItems.length) * 1000) / 10 : null,
      ];
    };
    const days = weekRange(week).days.map((date) => row(date, alarms.filter((a) => localDate(a.raisedAt) === date), items.filter((i) => i.date === date)));
    return toCsv(
      ["Date", "Alarms", "Medium priority", "High priority", "Escalations", "Median minutes to acknowledge", "Max minutes to acknowledge",
        "Handover items", "Confirmed in time", "Confirmed in time %"],
      [...days, row(`Week ${week}`, alarms, items)],
    );
  }
}
