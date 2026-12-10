import {
  calculateNews2, CONSCIOUSNESS_LABEL, PARAMETER_INFO, PLAUSIBLE_RANGE, VITAL_PARAMETERS,
  type Consciousness, type News2Inputs, type VitalParameter,
} from "../../../shared/news2";
import type { ManualObservationDto } from "../../../shared/types";
import { DomainError, type Actor, type Admission, type ManualObservation, type News2Score } from "../model";
import type { AlarmService } from "./alarms";
import { MINUTE, type ServiceContext } from "./context";
import { nameResolver, observationDto } from "./dto";
import { hashApiKey } from "./monitors";

export interface ReadingInput {
  parameter?: unknown;
  value?: unknown;
  measuredAt?: unknown;
}

export interface IngestResult {
  accepted: number;
  rejected: { index: number; reason: string }[];
}

const CONSCIOUSNESS: Consciousness[] = ["alert", "confusion", "voice", "pain", "unresponsive"];
/** A reading may carry a measurement time at most this far in the future (clock drift of a monitor). */
const MAX_FUTURE_MS = 60_000;
/** Scores without any new reading are recalculated after this time, so a silent monitor turns the score incomplete. */
const STALE_SCORE_MS = MINUTE;

/**
 * C1-F3 Receive vital signs, C1-F4 Enter manual observations, C1-F5 Calculate NEWS2.
 */
export class ScoringService {
  constructor(private readonly ctx: ServiceContext, private readonly alarms: AlarmService) {}

  /** C1-F3: validates and stores readings of a monitor, then recalculates the NEWS2 score. */
  ingest(apiKey: string | undefined, readings: ReadingInput[]): IngestResult {
    const now = this.ctx.clock.now();
    const nowIso = now.toISOString();
    const store = this.ctx.store;
    const reject = (monitorId: string | null, reason: string, detail: string) => store.rejected.insert({ receivedAt: nowIso, monitorId, reason, detail });

    const monitor = apiKey ? store.monitors.byKeyHash(hashApiKey(apiKey)) : undefined;
    if (!monitor) {
      reject(null, "Invalid API key", `${readings.length} reading(s)`);
      throw new DomainError(401, "Invalid API key.", "invalid-key");
    }
    if (!monitor.active) {
      reject(monitor.id, "Monitor deactivated", `${readings.length} reading(s)`);
      throw new DomainError(403, "This monitor is deactivated.", "deactivated");
    }
    const assignment = store.assignments.activeForMonitor(monitor.id);
    if (!assignment) {
      reject(monitor.id, "No assignment", `${readings.length} reading(s)`);
      throw new DomainError(409, "This monitor is not assigned to an admission.", "unassigned");
    }

    const result: IngestResult = { accepted: 0, rejected: [] };
    store.tx(() => {
      readings.forEach((r, index) => {
        const problem = ScoringService.validate(r, now);
        if (problem) {
          result.rejected.push({ index, reason: problem });
          reject(monitor.id, "Invalid reading", problem);
          return;
        }
        store.readings.insert({
          admissionId: assignment.admissionId, monitorId: monitor.id, parameter: r.parameter as VitalParameter,
          value: r.value as number, measuredAt: r.measuredAt ? new Date(r.measuredAt as string).toISOString() : nowIso, receivedAt: nowIso,
        });
        result.accepted++;
      });
      if (result.accepted > 0) this.recalculate(assignment.admissionId);
    });
    if (result.accepted === 0) throw new DomainError(422, result.rejected.map((r) => r.reason).join("; ") || "No readings.", "invalid-readings");
    return result;
  }

  /** Returns why a reading is invalid, or null when it is valid (C1-F3 rules). */
  static validate(r: ReadingInput, now: Date): string | null {
    if (typeof r !== "object" || r === null) return "A reading must be an object.";
    if (!VITAL_PARAMETERS.includes(r.parameter as VitalParameter)) return `Unknown parameter "${String(r.parameter)}".`;
    const p = r.parameter as VitalParameter;
    if (typeof r.value !== "number" || !Number.isFinite(r.value)) return `${PARAMETER_INFO[p].label}: the value must be a number.`;
    const range = PLAUSIBLE_RANGE[p];
    if (r.value < range.min || r.value > range.max) {
      return `${PARAMETER_INFO[p].label} ${r.value} is improbable (allowed ${range.min} to ${range.max} ${PARAMETER_INFO[p].unit}).`.replace(" .", ".");
    }
    if (r.measuredAt !== undefined) {
      const t = typeof r.measuredAt === "string" ? Date.parse(r.measuredAt) : NaN;
      if (!Number.isFinite(t)) return "measuredAt must be an ISO 8601 time.";
      if (t > now.getTime() + MAX_FUTURE_MS) return "measuredAt lies in the future.";
    }
    return null;
  }

  /** C1-F4: records level of consciousness and supplemental oxygen; valid until changed; triggers recalculation. */
  recordObservation(actor: Actor, admissionId: string, consciousness: unknown, supplementalOxygen: unknown): ManualObservationDto {
    if (!CONSCIOUSNESS.includes(consciousness as Consciousness)) throw new DomainError(422, "Choose the level of consciousness (ACVPU).");
    if (typeof supplementalOxygen !== "boolean") throw new DomainError(422, "Say whether the patient breathes air or takes supplemental oxygen.");
    const adm = this.activeAdmission(admissionId);
    const o: ManualObservation = {
      id: this.ctx.newId(), admissionId: adm.id, consciousness: consciousness as Consciousness, supplementalOxygen,
      recordedAt: this.ctx.clock.now().toISOString(), recordedBy: actor.id,
    };
    this.ctx.store.tx(() => {
      this.ctx.store.observations.insert(o);
      this.recalculate(adm.id);
    });
    this.ctx.events.emit("changed", ["ward", `admission:${adm.id}`, "handover"]);
    return observationDto(o, nameResolver(this.ctx));
  }

  /**
   * C1-F5: calculates NEWS2 from the latest value of each parameter and stores it.
   * An identical result to the previous score only updates its time, so the score history
   * keeps one row per change; then the alarm rules are applied (C2-F2).
   */
  recalculate(admissionId: string): News2Score | undefined {
    const store = this.ctx.store;
    const adm = store.admissions.byId(admissionId);
    if (!adm || adm.dischargedAt) return undefined;
    const patient = store.patients.byId(adm.patientId)!;
    const now = this.ctx.clock.now();
    const nowIso = now.toISOString();

    const inputs: News2Inputs = { vitals: {}, manual: null };
    for (const p of VITAL_PARAMETERS) {
      const r = store.readings.latest(adm.id, p, nowIso);
      if (r) inputs.vitals[p] = { value: r.value, at: r.measuredAt };
    }
    const m = store.observations.latest(adm.id, nowIso);
    if (m) inputs.manual = { consciousness: m.consciousness, supplementalOxygen: m.supplementalOxygen, at: m.recordedAt };

    const result = calculateNews2(inputs, now, patient);
    const previous = store.scores.latest(adm.id);
    const same = previous && previous.status === result.status && previous.total === result.total && previous.redScore === result.redScore
      && JSON.stringify(previous.missing) === JSON.stringify(result.missing)
      && previous.parameters.every((p, i) => p.points === result.parameters[i]?.points);

    let score: News2Score;
    if (same) {
      store.scores.touch(previous.id, nowIso, result.parameters);
      score = { ...previous, parameters: result.parameters, lastCalculatedAt: nowIso };
    } else {
      const row = {
        admissionId: adm.id, status: result.status, total: result.total, risk: result.risk, redScore: result.redScore,
        parameters: result.parameters, missing: result.missing, notApplicableReason: result.notApplicableReason ?? null,
        calculatedAt: nowIso, lastCalculatedAt: nowIso,
      };
      score = { ...row, id: store.scores.insert(row) };
    }
    this.alarms.onScore(adm, score, same ? undefined : previous);
    this.ctx.events.emit("changed", same ? ["readings"] : ["ward", "readings", `admission:${adm.id}`, "handover"]);
    return score;
  }

  /** Recalculates scores that got no new reading for a minute, so missing values show up (run by the scheduler). */
  recalculateStale(): void {
    const cutoff = this.ctx.clock.now().getTime() - STALE_SCORE_MS;
    for (const adm of this.ctx.store.admissions.active(this.ctx.ward().id)) {
      const s = this.ctx.store.scores.latest(adm.id);
      if (!s || new Date(s.lastCalculatedAt).getTime() < cutoff) this.recalculate(adm.id);
    }
  }

  private activeAdmission(id: string): Admission {
    const adm = this.ctx.store.admissions.byId(id);
    if (!adm) throw new DomainError(404, "Admission not found.");
    if (adm.dischargedAt) throw new DomainError(409, "The patient has been discharged.");
    return adm;
  }

  static describeObservation(o: Pick<ManualObservation, "consciousness" | "supplementalOxygen">): string {
    return `${CONSCIOUSNESS_LABEL[o.consciousness]}, ${o.supplementalOxygen ? "on supplemental oxygen" : "breathing air"}`;
  }
}
