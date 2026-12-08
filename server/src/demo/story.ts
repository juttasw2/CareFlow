/**
 * The night of Paul Rochat (A1 scenarios S1 to S4) as demo data.
 *
 * Times are minutes relative to local midnight of the story day D (the morning after the night):
 * Paul is admitted at 19:30 on D-1 (minute -270) and deteriorates at 02:40 on D (minute 160).
 * Every NEWS2 score in the story follows from the vital signs below; nothing is hard-coded.
 */
import { createHash } from "node:crypto";
import { bandOf, normalise, type Consciousness, type VitalParameter } from "../../../shared/news2";
import type { Role } from "../../../shared/types";

export const DEMO_PASSWORD = "careflow";
export const WARD = { id: "w-3b", code: "3B", name: "Cardiology", beds: 24 };

export interface StoryUser { id: string; username: string; displayName: string; role: Role; active?: boolean }

export const USERS: StoryUser[] = [
  { id: "u-lea", username: "lea.fontaine", displayName: "Léa Fontaine", role: "nurse" },
  { id: "u-nadia", username: "nadia.rossier", displayName: "Nadia Rossier", role: "nurse" },
  { id: "u-marc", username: "marc.jacquier", displayName: "Marc Jacquier", role: "nurse" },
  { id: "u-andrea", username: "andrea.baumann", displayName: "Andrea Baumann", role: "head_nurse" },
  { id: "u-weber", username: "jonas.weber", displayName: "Dr. Jonas Weber", role: "doctor" },
  { id: "u-keller", username: "sara.keller", displayName: "Dr. Sara Keller", role: "doctor" },
  { id: "u-thomas", username: "thomas.brunner", displayName: "Thomas Brunner", role: "admin" },
  { id: "u-ines", username: "ines.moser", displayName: "Ines Moser", role: "nurse", active: false },
];

export type Vitals = Record<VitalParameter, number | null>;

export interface StoryPatient {
  key: string;
  bed: number;
  monitor: string;
  patientNumber: string;
  familyName: string;
  givenName: string;
  dateOfBirth: string;
  /** Minutes relative to D 00:00. */
  admittedAt: number;
  admittedBy: string;
  consciousness: Consciousness;
  oxygen: boolean;
  /** Vital signs from a minute on; the last segment that started applies. */
  segments: { from: number; vitals: Vitals }[];
  /** Vital signs once the doctor has treated the deterioration (the alarm was closed). */
  afterTreatment?: { deteriorationFrom: number; vitals: Vitals };
  dischargedAt?: number;
}

const v = (respirationRate: number, oxygenSaturation: number, systolicBP: number, pulse: number, temperature: number | null): Vitals =>
  ({ respirationRate, oxygenSaturation, systolicBP, pulse, temperature });

export const PAUL_NUMBER = "2041873";

export const PATIENTS: StoryPatient[] = [
  {
    key: "rey", bed: 1, monitor: "MON-01", patientNumber: "2039114", familyName: "Rey", givenName: "Anne-Marie", dateOfBirth: "1968-05-21",
    admittedAt: -2030, admittedBy: "u-nadia", consciousness: "alert", oxygen: false,
    segments: [{ from: -99999, vitals: v(18, 95, 126, 95, 36.9) }], // NEWS2 2
  },
  {
    key: "dubois", bed: 3, monitor: "MON-03", patientNumber: "2038650", familyName: "Dubois", givenName: "Hélène", dateOfBirth: "1945-02-11",
    admittedAt: -3700, admittedBy: "u-nadia", consciousness: "alert", oxygen: true,
    segments: [
      { from: -99999, vitals: v(19, 95, 114, 84, 37.4) }, // 3 (with oxygen)
      { from: 90, vitals: v(21, 95, 112, 86, 37.6) }, // 01:30 → 5, medium alarm
      { from: 110, vitals: v(22, 94, 102, 88, 38.4) }, // 01:50 → 7, priority high
      { from: 230, vitals: v(20, 95, 108, 84, 37.8) }, // 03:50 → 4, improving
    ],
  },
  {
    key: "favre", bed: 5, monitor: "MON-05", patientNumber: "2040277", familyName: "Favre", givenName: "Jean", dateOfBirth: "1949-08-30",
    admittedAt: -1850, admittedBy: "u-marc", consciousness: "alert", oxygen: false,
    segments: [{ from: -99999, vitals: v(16, 95, 138, 74, 36.6) }], // 1
  },
  {
    key: "rochat", bed: 7, monitor: "MON-07", patientNumber: PAUL_NUMBER, familyName: "Rochat", givenName: "Paul", dateOfBirth: "1954-03-14",
    admittedAt: -270, admittedBy: "u-lea", consciousness: "alert", oxygen: false,
    segments: [
      { from: -99999, vitals: v(18, 96, 128, 92, 37.2) }, // 19:30 → 1 (S1)
      { from: -210, vitals: v(18, 95, 128, 92, 37.2) }, // 20:30 → 2
      { from: 160, vitals: v(23, 92, 118, 112, 37.9) }, // 02:40 → 6 (S2)
    ],
    afterTreatment: { deteriorationFrom: 160, vitals: v(19, 96, 122, 96, 37.6) }, // → 1 on air, 3 with oxygen
    dischargedAt: 690,
  },
  {
    key: "marchetti", bed: 9, monitor: "MON-09", patientNumber: "2040903", familyName: "Marchetti", givenName: "Sofia", dateOfBirth: "1957-06-02",
    admittedAt: -1310, admittedBy: "u-nadia", consciousness: "alert", oxygen: false,
    segments: [{ from: -99999, vitals: v(14, 98, 124, 68, 36.8) }], // 0
  },
  {
    key: "zbinden", bed: 10, monitor: "MON-10", patientNumber: "2037788", familyName: "Zbinden", givenName: "Urs", dateOfBirth: "1943-01-19",
    admittedAt: -4400, admittedBy: "u-marc", consciousness: "alert", oxygen: false,
    segments: [{ from: -99999, vitals: v(21, 96, 132, 92, 37.0) }], // 3
  },
  {
    key: "bernasconi", bed: 12, monitor: "MON-12", patientNumber: "2041502", familyName: "Bernasconi", givenName: "Marco", dateOfBirth: "1962-10-07",
    admittedAt: -1480, admittedBy: "u-lea", consciousness: "alert", oxygen: false,
    segments: [
      { from: -99999, vitals: v(16, 96, 116, 92, 36.8) }, // 1
      { from: 155, vitals: v(16, 96, 89, 92, 36.8) }, // 02:35 → 4 with a red score (BP)
      { from: 175, vitals: v(16, 96, 104, 92, 36.8) }, // 02:55 → 2 after fluids
    ],
  },
  {
    key: "morel", bed: 14, monitor: "MON-14", patientNumber: "2041330", familyName: "Morel", givenName: "Claire", dateOfBirth: "1974-04-25",
    admittedAt: -1500, admittedBy: "u-lea", consciousness: "alert", oxygen: false,
    segments: [
      { from: -99999, vitals: v(15, 97, 121, 72, 36.9) }, // 0
      { from: 140, vitals: v(15, 97, 121, 72, null) }, // 02:20 temperature probe off → incomplete from 02:35
      { from: 195, vitals: v(15, 97, 121, 72, 36.8) }, // 03:15 reattached
    ],
  },
];

export const PATIENT_BY_NUMBER = new Map(PATIENTS.map((p) => [p.patientNumber, p]));

/** Healthy profile for patients admitted during a demo who are not part of the story. */
export const DEFAULT_VITALS: Vitals = v(16, 97, 126, 76, 36.8);

export function vitalsAt(p: StoryPatient | undefined, minute: number, treatedAtMinute: number | null): Vitals {
  if (!p) return DEFAULT_VITALS;
  if (p.afterTreatment && treatedAtMinute !== null && minute >= treatedAtMinute && minute >= p.afterTreatment.deteriorationFrom) return p.afterTreatment.vitals;
  let current = p.segments[0].vitals;
  for (const s of p.segments) if (s.from <= minute) current = s.vitals;
  return current;
}

/** Small natural variation that never leaves the NEWS2 band of the target value, so the score stays stable. */
const SPREAD: Record<VitalParameter, number> = { respirationRate: 1, oxygenSaturation: 1, systolicBP: 3, pulse: 3, temperature: 0.1 };

export function jitter(parameter: VitalParameter, target: number, seed: string): number {
  const h = createHash("sha256").update(seed).digest();
  const r = (h[0] / 255) * 2 - 1; // -1 … 1
  const raw = normalise(parameter, target + Math.round(r) * SPREAD[parameter]);
  const band = bandOf(parameter, target);
  return Math.min(band.max, Math.max(band.min, raw));
}

/** Readings of one monitor at time t (minute of the story), with variation; omitted parameters are not sent. */
export function readingsAt(key: string, vitals: Vitals, t: Date): { parameter: VitalParameter; value: number; measuredAt: string }[] {
  const out: { parameter: VitalParameter; value: number; measuredAt: string }[] = [];
  for (const [parameter, target] of Object.entries(vitals) as [VitalParameter, number | null][]) {
    if (target === null) continue;
    out.push({ parameter, value: jitter(parameter, target, `${key}|${parameter}|${Math.floor(t.getTime() / 5000)}`), measuredAt: t.toISOString() });
  }
  return out;
}

/** Deterministic API key of a demo monitor; real monitors get a random key at registration (C1-F1). */
export function demoApiKey(serial: string): string {
  return `cfk_demo_${createHash("sha256").update(`careflow-demo-monitor:${serial}`).digest("base64url").slice(0, 32)}`;
}

/* ---------------------------------- Notes and remarks ---------------------------------- */

export const NOTES = {
  paulRestless: "Restless, says he is short of breath lying flat. Head of the bed raised.",
  duboisReview: "Reviewed at the bedside. Diuretic given IV, oxygen increased to 4 L/min. Re-assess at 03:30.",
  bernasconiClose: "BP 104 after legs raised and fluids per protocol. Dr. Weber informed by phone.",
  paulClose: "Examined at the bedside. Oxygen 2 L/min by nasal cannula prescribed. ECG and chest X-ray in the morning.",
  morelProbe: "Temperature probe had come off. Reattached, 36.8 °C.",
  duboisClose: "Improving after the diuretic, NEWS2 4. Continue hourly observations.",
  paulSleep: "Slept from 04:00. SpO₂ stable on 2 L/min.",
  paulRemark: "On 2 litres of oxygen since 03:10, check in the morning round.",
  duboisRemark: "Diuretic given at 02:20. Check fluid balance and weight in the morning round.",
  bernasconiRemark: "BP fell to 89 at 02:35, recovered after fluids. Repeat BP in the morning round.",
  paulAdmitRemark: "Admitted at 19:30 from the cardiac unit. Settled, no complaints.",
  zbindenRemark: "Breathes a little fast at rest, as on admission. No change.",
};

export const HISTORY_CLOSING_NOTES = [
  "Repositioned, oxygen saturation back to 95% within minutes.",
  "Doctor reviewed, fluids per protocol, BP recovered.",
  "Paracetamol given for fever, temperature falling.",
  "Pain relief given, pulse settled after 20 minutes.",
  "Nebuliser given, breathing rate back to normal.",
  "Sensor had slipped. Repositioned, values plausible again.",
  "Reviewed by the doctor on duty, plan unchanged, observations hourly.",
];

export const HISTORY_PATIENTS = [
  { patientNumber: "2033105", familyName: "Aebischer", givenName: "Louis", dateOfBirth: "1951-07-14", bed: 2 },
  { patientNumber: "2034478", familyName: "Clerc", givenName: "Monique", dateOfBirth: "1947-11-03", bed: 4 },
  { patientNumber: "2035012", familyName: "Schneider", givenName: "Peter", dateOfBirth: "1960-02-27", bed: 6 },
  { patientNumber: "2035569", familyName: "Bovet", givenName: "Isabelle", dateOfBirth: "1955-09-09", bed: 8 },
  { patientNumber: "2036140", familyName: "Gremaud", givenName: "André", dateOfBirth: "1939-12-21", bed: 11 },
  { patientNumber: "2036633", familyName: "Ruffieux", givenName: "Chantal", dateOfBirth: "1958-04-16", bed: 13 },
];

/** Deterministic random numbers (mulberry32) so the demo history is the same on every load. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
