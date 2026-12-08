import { colourBand, VITAL_PARAMETERS, type VitalParameter } from "../../../shared/news2";
import { shiftAt } from "../../../shared/time";
import type { ActivityDto, AdmissionDetailDto, ManualObservationDto, TileDto, TrendDto, TrendPoint, WardDto } from "../../../shared/types";
import { DomainError, type Admission, type News2Score } from "../model";
import { AlarmService } from "./alarms";
import { HOUR, MINUTE, type ServiceContext } from "./context";
import { alarmDto, nameResolver, noteDto, observationDto, patientSummary, scoreDto } from "./dto";
import type { ShiftService } from "./shifts";
import { ScoringService } from "./scoring";

/** A monitor counts as live when a reading arrived in the last 30 seconds. */
const LIVE_MS = 30_000;
const BAND_RANK = { high: 0, medium: 1, "red-score": 2, low: 3, none: 4 } as const;

/** C2-F1 Ward dashboard and C1-F6 View patient trend. */
export class WardService {
  constructor(private readonly ctx: ServiceContext, private readonly shifts: ShiftService) {}

  dashboard(): WardDto {
    const ward = this.ctx.ward();
    const now = this.ctx.clock.now();
    const shift = shiftAt(now);
    const admissions = this.ctx.store.admissions.active(ward.id);
    const name = nameResolver(this.ctx);
    const tiles = admissions.map((a) => this.tile(a, now, name)).sort(WardService.order);
    const occupied = new Set(admissions.map((a) => a.bed));
    const doctor = this.shifts.doctorOnDuty(shift.key);
    return {
      ward, now: now.toISOString(), shift,
      doctorOnDuty: doctor ? this.shifts.dto(doctor) : null,
      tiles,
      freeBeds: Array.from({ length: ward.beds }, (_, i) => i + 1).filter((b) => !occupied.has(b)),
      openAlarms: tiles.flatMap((t) => (t.alarm ? [t.alarm] : [])).sort(AlarmService.order),
      closedThisShift: this.ctx.store.alarms.closedBetween(shift.start, now.toISOString()),
      lastReadingAt: this.ctx.store.readings.lastReceived(this.ctx.store.assignments.allActive().map((a) => a.monitorId)),
    };
  }

  /** C2-F1: highest score first; incomplete scores after the complete ones; then by bed. */
  static order(a: TileDto, b: TileDto): number {
    const ta = a.score?.status === "complete" ? a.score.total! : -1;
    const tb = b.score?.status === "complete" ? b.score.total! : -1;
    if (ta !== tb) return tb - ta;
    const ba = BAND_RANK[a.score?.band ?? "none"];
    const bb = BAND_RANK[b.score?.band ?? "none"];
    return ba - bb || a.bed - b.bed;
  }

  tile(adm: Admission, now: Date, name = nameResolver(this.ctx)): TileDto {
    const store = this.ctx.store;
    const patient = store.patients.byId(adm.patientId)!;
    const latest = store.scores.latest(adm.id);
    const assignment = store.assignments.activeForAdmission(adm.id);
    const monitor = assignment ? store.monitors.byId(assignment.monitorId) : undefined;
    const lastReadingAt = monitor ? store.monitors.lastReadingAt(monitor.id) : null;
    const open = store.alarms.openFor(adm.id);
    const manual = store.observations.latest(adm.id, now.toISOString());
    const history = store.scores.range(adm.id, new Date(now.getTime() - 6 * HOUR).toISOString(), now.toISOString());
    return {
      bed: adm.bed, admissionId: adm.id, patient: patientSummary(patient, now),
      monitor: monitor ? { monitorId: monitor.id, serialNumber: monitor.serialNumber, lastReadingAt, live: !!lastReadingAt && now.getTime() - new Date(lastReadingAt).getTime() < LIVE_MS } : null,
      score: scoreDto(latest),
      history: WardService.hourlyMax(history, now, 6),
      alarm: open ? alarmDto(this.ctx, open, name, adm, patient) : null,
      manual: manual ? observationDto(manual, name) : null,
      admittedAt: adm.admittedAt,
      bandSince: this.bandSince(adm.id, latest, now),
    };
  }

  /** Highest complete NEWS2 per hour for the tile sparkline, oldest hour first. */
  static hourlyMax(scores: News2Score[], now: Date, hours: number): (number | null)[] {
    const end = now.getTime();
    const out: (number | null)[] = [];
    for (let h = hours; h >= 1; h--) {
      const from = end - h * HOUR;
      const to = end - (h - 1) * HOUR;
      let max: number | null = null;
      scores.forEach((s, i) => {
        const start = new Date(s.calculatedAt).getTime();
        const stop = i + 1 < scores.length ? new Date(scores[i + 1].calculatedAt).getTime() : end;
        if (start < to && stop > from && s.status === "complete" && s.total !== null) max = Math.max(max ?? 0, s.total);
      });
      out.push(max);
    }
    return out;
  }

  /** Time since when the current colour band holds (shown as "Since 02:40" on the tile). */
  private bandSince(admissionId: string, latest: News2Score | undefined, now: Date): string | null {
    if (!latest) return null;
    const band = colourBand(latest);
    const rows = this.ctx.store.scores.range(admissionId, new Date(now.getTime() - 24 * HOUR).toISOString(), now.toISOString());
    let since = latest.calculatedAt;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (colourBand(rows[i]) !== band) break;
      since = rows[i].calculatedAt;
    }
    return since;
  }

  detail(admissionId: string): AdmissionDetailDto {
    const store = this.ctx.store;
    const adm = store.admissions.byId(admissionId);
    if (!adm) throw new DomainError(404, "Admission not found.");
    const now = this.ctx.clock.now();
    const name = nameResolver(this.ctx);
    const patient = store.patients.byId(adm.patientId)!;
    const observations = store.observations.forAdmission(adm.id).map((o) => observationDto(o, name));
    const notes = store.notes.forAdmission(adm.id).map((n) => noteDto(this.ctx, n));
    const alarms = store.alarms.forAdmission(adm.id).map((a) => alarmDto(this.ctx, a, name, adm, patient));

    const activity: ActivityDto[] = [
      { kind: "admission" as const, at: adm.admittedAt, title: `Admitted by ${name(adm.admittedBy)}`, text: `Bed ${adm.bed}, ${this.ctx.ward().name}.` },
      ...[...observations].reverse().map((o, i, arr): ActivityDto => ({
        kind: "observation", at: o.recordedAt, title: `Manual observation by ${o.recordedBy}`,
        text: i === 0 ? ScoringService.describeObservation(o) + "." : WardService.changeText(arr[i - 1], o),
      })),
      ...notes.map((n): ActivityDto => ({ kind: "note", at: n.createdAt, title: `Note by ${n.author}`, text: n.text })),
      ...alarms.flatMap((a): ActivityDto[] => {
        const out: ActivityDto[] = [{
          kind: "alarm", at: a.raisedAt, title: `Alarm raised, NEWS2 ${a.triggerTotal}${a.triggerRedScore && a.triggerTotal < 5 ? " with a red score" : ""}`,
          text: a.triggerSummary ? `${a.triggerSummary}.` : "",
        }];
        if (a.priorityRaisedAt) out.push({ kind: "priority", at: a.priorityRaisedAt, title: "Priority raised to high", text: "NEWS2 reached 7 or more." });
        if (a.escalatedAt) out.push({
          kind: "escalated", at: a.escalatedAt, title: a.escalatedTo ? `Escalated to ${a.escalatedTo}` : "Escalated, no doctor checked in",
          text: a.escalatedAt === a.raisedAt || a.escalatedAt === a.priorityRaisedAt ? "High priority alarms go to the doctor on duty at once." : "Not acknowledged within 10 minutes.",
        });
        if (a.acknowledgedAt) out.push({ kind: "acknowledged", at: a.acknowledgedAt, title: `Acknowledged by ${a.acknowledgedBy}`, text: "" });
        if (a.closedAt) out.push({ kind: "closed", at: a.closedAt, title: `Alarm closed by ${a.closedBy}`, text: a.closingNote ?? "" });
        return out;
      }),
      ...store.assignments.forAdmission(adm.id).flatMap((x): ActivityDto[] => {
        const serial = store.monitors.byId(x.monitorId)?.serialNumber ?? "monitor";
        const out: ActivityDto[] = [{ kind: "monitor", at: x.assignedAt, title: `Monitor ${serial} assigned`, text: "" }];
        if (x.endedAt && x.endedAt !== adm.dischargedAt) out.push({ kind: "monitor", at: x.endedAt, title: `Monitor ${serial} removed`, text: "" });
        return out;
      }),
      ...(adm.dischargedAt ? [{ kind: "discharge" as const, at: adm.dischargedAt, title: `Discharged by ${name(adm.dischargedBy)}`, text: "" }] : []),
    ].sort((a, b) => b.at.localeCompare(a.at) || ORDER[a.kind] - ORDER[b.kind]);

    const base = adm.dischargedAt ? this.dischargedTile(adm, now) : this.tile(adm, now, name);
    return {
      ...base, patientId: patient.id, patientNumber: patient.patientNumber, dateOfBirth: patient.dateOfBirth,
      admittedBy: name(adm.admittedBy) ?? "", dischargedAt: adm.dischargedAt, observations, notes, alarms, activity,
    };
  }

  private dischargedTile(adm: Admission, now: Date): TileDto {
    const patient = this.ctx.store.patients.byId(adm.patientId)!;
    return {
      bed: adm.bed, admissionId: adm.id, patient: patientSummary(patient, now), monitor: null,
      score: scoreDto(this.ctx.store.scores.latest(adm.id)), history: [], alarm: null, manual: null, admittedAt: adm.admittedAt, bandSince: null,
    };
  }

  static changeText(prev: ManualObservationDto, o: ManualObservationDto): string {
    const parts: string[] = [];
    if (prev.supplementalOxygen !== o.supplementalOxygen) parts.push(o.supplementalOxygen ? "Supplemental oxygen started" : "Back on room air");
    if (prev.consciousness !== o.consciousness) parts.push(`Consciousness now ${ScoringService.describeObservation(o).split(",")[0].toLowerCase()}`);
    return parts.length ? parts.join(". ") + "." : `No change: ${ScoringService.describeObservation(o).toLowerCase()}.`;
  }

  /** C1-F6: NEWS2 and each vital sign over the last 6, 12 or 24 hours, with alarms on the time axis. */
  trend(admissionId: string, hours: number): TrendDto {
    if (![6, 12, 24].includes(hours)) throw new DomainError(422, "Choose 6, 12 or 24 hours.");
    const store = this.ctx.store;
    const adm = store.admissions.byId(admissionId);
    if (!adm) throw new DomainError(404, "Admission not found.");
    const now = this.ctx.clock.now();
    const to = adm.dischargedAt && adm.dischargedAt < now.toISOString() ? new Date(adm.dischargedAt) : now;
    const from = new Date(to.getTime() - hours * HOUR);
    const fromIso = from.toISOString();
    const toIso = to.toISOString();
    const bucket = (hours * 60) / 360; // 360 points per series at most
    const vitals = {} as Record<VitalParameter, TrendPoint[]>;
    for (const p of VITAL_PARAMETERS) {
      vitals[p] = store.readings.buckets(adm.id, p, fromIso, toIso, bucket).map((r) => ({ t: r.t, v: Math.round(r.v * (p === "temperature" ? 10 : 1)) / (p === "temperature" ? 10 : 1) }));
    }
    const name = nameResolver(this.ctx);
    const patient = store.patients.byId(adm.patientId)!;
    const scores = store.scores.range(adm.id, fromIso, toIso);
    return {
      admissionId: adm.id, hours, from: fromIso, to: toIso,
      news2: scores.map((s) => ({ t: s.calculatedAt < fromIso ? fromIso : s.calculatedAt, total: s.status === "complete" ? s.total : null })),
      vitals,
      alarms: store.alarms.activeDuring(adm.id, fromIso, new Date(to.getTime() + MINUTE).toISOString()).map((a) => alarmDto(this.ctx, a, name, adm, patient)),
      observations: store.observations.forAdmission(adm.id).filter((o) => o.recordedAt >= fromIso && o.recordedAt <= toIso).map((o) => observationDto(o, name)),
    };
  }
}

const ORDER: Record<ActivityDto["kind"], number> = {
  discharge: 0, closed: 1, acknowledged: 2, escalated: 3, priority: 4, alarm: 5, note: 6, observation: 7, monitor: 8, admission: 9,
};
