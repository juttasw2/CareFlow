/**
 * NEWS2 scoring (C1-F5), following Table 2 of the A1 specification
 * (Royal College of Physicians, 2017). Release 1 uses SpO2 scale 1 only.
 *
 * Pure functions without external dependencies, shared by server (scoring service) and
 * client (explanations on screen), so both always use the same chart.
 */

import { wardParts } from "./time";

export type VitalParameter = "respirationRate" | "oxygenSaturation" | "systolicBP" | "pulse" | "temperature";
export type Consciousness = "alert" | "confusion" | "voice" | "pain" | "unresponsive";
export type NewsParameter = VitalParameter | "supplementalOxygen" | "consciousness";
export type RiskLevel = "low" | "medium" | "high";

export const VITAL_PARAMETERS: readonly VitalParameter[] = ["respirationRate", "oxygenSaturation", "systolicBP", "pulse", "temperature"];

/** Order of the seven parameters as in the NEWS2 chart. */
export const NEWS_PARAMETERS: readonly NewsParameter[] = [
  "respirationRate", "oxygenSaturation", "supplementalOxygen", "systolicBP", "pulse", "consciousness", "temperature",
];

export const PARAMETER_INFO: Record<NewsParameter, { label: string; short: string; unit: string }> = {
  respirationRate: { label: "Respiration rate", short: "RR", unit: "/min" },
  oxygenSaturation: { label: "SpO₂, scale 1", short: "SpO₂", unit: "%" },
  supplementalOxygen: { label: "Air or oxygen", short: "O₂", unit: "" },
  systolicBP: { label: "Systolic BP", short: "BP", unit: "mmHg" },
  pulse: { label: "Pulse", short: "HR", unit: "/min" },
  consciousness: { label: "Consciousness", short: "ACVPU", unit: "" },
  temperature: { label: "Temperature", short: "Temp", unit: "°C" },
};

export const CONSCIOUSNESS_LABEL: Record<Consciousness, string> = {
  alert: "Alert",
  confusion: "New confusion",
  voice: "Voice",
  pain: "Pain",
  unresponsive: "Unresponsive",
};

/** Plausible ranges for monitor readings (C1-F3); values outside are rejected. */
export const PLAUSIBLE_RANGE: Record<VitalParameter, { min: number; max: number }> = {
  respirationRate: { min: 0, max: 80 },
  oxygenSaturation: { min: 50, max: 100 },
  systolicBP: { min: 40, max: 300 },
  pulse: { min: 20, max: 250 },
  temperature: { min: 30, max: 45 },
};

/** Values are scored after rounding: temperature to 0.1 °C, all others to whole numbers. */
export function normalise(parameter: VitalParameter, value: number): number {
  return parameter === "temperature" ? Math.round(value * 10) / 10 : Math.round(value);
}

/** One row of the scoring chart: inclusive upper bound and the points for values up to it. */
interface Band { max: number; points: 0 | 1 | 2 | 3 }

const CHART: Record<VitalParameter, Band[]> = {
  // ≤8: 3 | 9–11: 1 | 12–20: 0 | 21–24: 2 | ≥25: 3
  respirationRate: [{ max: 8, points: 3 }, { max: 11, points: 1 }, { max: 20, points: 0 }, { max: 24, points: 2 }, { max: Infinity, points: 3 }],
  // ≤91: 3 | 92–93: 2 | 94–95: 1 | ≥96: 0
  oxygenSaturation: [{ max: 91, points: 3 }, { max: 93, points: 2 }, { max: 95, points: 1 }, { max: Infinity, points: 0 }],
  // ≤90: 3 | 91–100: 2 | 101–110: 1 | 111–219: 0 | ≥220: 3
  systolicBP: [{ max: 90, points: 3 }, { max: 100, points: 2 }, { max: 110, points: 1 }, { max: 219, points: 0 }, { max: Infinity, points: 3 }],
  // ≤40: 3 | 41–50: 1 | 51–90: 0 | 91–110: 1 | 111–130: 2 | ≥131: 3
  pulse: [{ max: 40, points: 3 }, { max: 50, points: 1 }, { max: 90, points: 0 }, { max: 110, points: 1 }, { max: 130, points: 2 }, { max: Infinity, points: 3 }],
  // ≤35.0: 3 | 35.1–36.0: 1 | 36.1–38.0: 0 | 38.1–39.0: 1 | ≥39.1: 2
  temperature: [{ max: 35.0, points: 3 }, { max: 36.0, points: 1 }, { max: 38.0, points: 0 }, { max: 39.0, points: 1 }, { max: Infinity, points: 2 }],
};

export function scoreVital(parameter: VitalParameter, value: number): 0 | 1 | 2 | 3 {
  const v = normalise(parameter, value);
  for (const band of CHART[parameter]) if (v <= band.max) return band.points;
  return 3;
}

/** The band of the chart a value falls in, as [min, max] in normalised units (used to keep simulated noise inside a band). */
export function bandOf(parameter: VitalParameter, value: number): { min: number; max: number; points: number } {
  const v = normalise(parameter, value);
  const step = parameter === "temperature" ? 0.1 : 1;
  let lower = -Infinity;
  for (const band of CHART[parameter]) {
    if (v <= band.max) return { min: lower === -Infinity ? PLAUSIBLE_RANGE[parameter].min : lower, max: band.max === Infinity ? PLAUSIBLE_RANGE[parameter].max : band.max, points: band.points };
    lower = Math.round((band.max + step) * 10) / 10;
  }
  return { min: lower, max: PLAUSIBLE_RANGE[parameter].max, points: 3 };
}

export function scoreOxygen(supplementalOxygen: boolean): 0 | 2 {
  return supplementalOxygen ? 2 : 0;
}

export function scoreConsciousness(level: Consciousness): 0 | 3 {
  return level === "alert" ? 0 : 3;
}

export function riskOf(total: number): RiskLevel {
  if (total >= 7) return "high";
  if (total >= 5) return "medium";
  return "low";
}

export interface ParameterScore {
  parameter: NewsParameter;
  /** Number for vital signs, boolean for oxygen, ACVPU level for consciousness; null when missing. */
  value: number | boolean | Consciousness | null;
  points: number | null;
  /** Time the value was measured or entered (ISO). */
  at: string | null;
  source: "monitor" | "manual";
}

export interface News2Inputs {
  vitals: Partial<Record<VitalParameter, { value: number; at: string }>>;
  manual: { consciousness: Consciousness; supplementalOxygen: boolean; at: string } | null;
}

export type ScoreStatus = "complete" | "incomplete" | "not-applicable";

export interface News2Result {
  status: ScoreStatus;
  total: number | null;
  risk: RiskLevel | null;
  redScore: boolean;
  parameters: ParameterScore[];
  missing: NewsParameter[];
  /** Reason why NEWS2 does not apply (under 16, pregnant). */
  notApplicableReason?: string;
}

/** Vital signs older than this make the score incomplete (C1-F5). */
export const MAX_VALUE_AGE_MINUTES = 15;

/**
 * Calculates NEWS2 from the latest values (C1-F5).
 * - Vital signs older than 15 minutes count as missing; manual observations stay valid until changed (C1-F4).
 * - Any missing parameter gives an incomplete score: no total, no risk, no alarm.
 * - No score for patients under 16 or pregnant patients.
 */
export function calculateNews2(inputs: News2Inputs, now: Date, patient: { dateOfBirth: string; pregnant: boolean }): News2Result {
  const parameters: ParameterScore[] = [];
  const missing: NewsParameter[] = [];
  const oldest = now.getTime() - MAX_VALUE_AGE_MINUTES * 60_000;

  for (const p of NEWS_PARAMETERS) {
    if (p === "supplementalOxygen" || p === "consciousness") {
      const m = inputs.manual;
      if (!m) {
        parameters.push({ parameter: p, value: null, points: null, at: null, source: "manual" });
        missing.push(p);
      } else if (p === "supplementalOxygen") {
        parameters.push({ parameter: p, value: m.supplementalOxygen, points: scoreOxygen(m.supplementalOxygen), at: m.at, source: "manual" });
      } else {
        parameters.push({ parameter: p, value: m.consciousness, points: scoreConsciousness(m.consciousness), at: m.at, source: "manual" });
      }
      continue;
    }
    const reading = inputs.vitals[p];
    if (!reading || new Date(reading.at).getTime() < oldest) {
      parameters.push({ parameter: p, value: reading ? normalise(p, reading.value) : null, points: null, at: reading?.at ?? null, source: "monitor" });
      missing.push(p);
    } else {
      parameters.push({ parameter: p, value: normalise(p, reading.value), points: scoreVital(p, reading.value), at: reading.at, source: "monitor" });
    }
  }

  const age = ageInYears(patient.dateOfBirth, now);
  if (age < 16 || patient.pregnant) {
    return {
      status: "not-applicable", total: null, risk: null, redScore: false, parameters, missing,
      notApplicableReason: patient.pregnant ? "NEWS2 is not used during pregnancy" : "NEWS2 is not used under 16 years",
    };
  }
  if (missing.length > 0) return { status: "incomplete", total: null, risk: null, redScore: false, parameters, missing };

  const total = parameters.reduce((sum, p) => sum + (p.points ?? 0), 0);
  const redScore = parameters.some((p) => p.points === 3);
  return { status: "complete", total, risk: riskOf(total), redScore, parameters, missing };
}

/** The part of a score that the alarm rule looks at. */
export type ScoreSummary = Pick<News2Result, "status" | "total" | "redScore">;

/**
 * Alarm level of a score (C2-F2): 0 below the threshold, 1 for a total of 5 or 6 or a red score,
 * 2 for a total of 7 or more. Incomplete scores have no level.
 */
export function alarmLevel(score: ScoreSummary): 0 | 1 | 2 | null {
  if (score.status !== "complete" || score.total === null) return null;
  if (score.total >= 7) return 2;
  if (score.total >= 5 || score.redScore) return 1;
  return 0;
}

/** Dashboard colour band (C2-F1): red for high, orange for medium, yellow for a red score, green for low. */
export type ColourBand = "high" | "medium" | "red-score" | "low" | "none";

export function colourBand(score: { status: ScoreStatus; total: number | null; risk: RiskLevel | null; redScore: boolean } | null): ColourBand {
  if (!score || score.status !== "complete") return "none";
  if (score.risk === "high") return "high";
  if (score.risk === "medium") return "medium";
  if (score.redScore) return "red-score";
  return "low";
}

/** Clinical response per risk level (RCP 2017, abbreviated). */
export const RESPONSE: Record<ColourBand, string> = {
  high: "Emergency assessment by the doctor on duty. Continuous monitoring.",
  medium: "Urgent review by the doctor on duty. Observations at least every hour.",
  "red-score": "Urgent review of the parameter that scores 3. Observations at least every hour.",
  low: "Routine monitoring by the nurse.",
  none: "Score paused until all values are available.",
};

export function ageInYears(dateOfBirth: string, now: Date): number {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  const local = wardParts(now);
  let age = local.year - y;
  const beforeBirthday = local.month < m || (local.month === m && local.day < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export function formatValue(p: ParameterScore): string {
  if (p.value === null) return "–";
  if (p.parameter === "supplementalOxygen") return p.value ? "Oxygen" : "Air";
  if (p.parameter === "consciousness") return CONSCIOUSNESS_LABEL[p.value as Consciousness];
  if (p.parameter === "temperature") return (p.value as number).toFixed(1);
  return String(p.value);
}
