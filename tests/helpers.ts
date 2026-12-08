import type { VitalParameter, Consciousness } from "../shared/news2";
import type { Role } from "../shared/types";
import { Db } from "../server/src/data/db";
import { WARD } from "../server/src/demo/story";
import type { Actor, Admission } from "../server/src/model";
import { createServices, type Services } from "../server/src/services";
import { hashPassword } from "../server/src/services/auth";
import { ManualClock } from "../server/src/services/context";

/** Monday 7 December 2026, 01:00 ward time (00:00 UTC): the night shift of scenario S2. */
export const T0 = new Date("2026-12-07T00:00:00.000Z");
export const PASSWORD = "careflow-test";

export const USERS: { id: string; username: string; displayName: string; role: Role }[] = [
  { id: "u-lea", username: "lea", displayName: "Léa Fontaine", role: "nurse" },
  { id: "u-nadia", username: "nadia", displayName: "Nadia Rossier", role: "nurse" },
  { id: "u-andrea", username: "andrea", displayName: "Andrea Baumann", role: "head_nurse" },
  { id: "u-weber", username: "weber", displayName: "Dr. Jonas Weber", role: "doctor" },
  { id: "u-keller", username: "keller", displayName: "Dr. Sara Keller", role: "doctor" },
  { id: "u-thomas", username: "thomas", displayName: "Thomas Brunner", role: "admin" },
];

export const key = (serial: string) => `test-key-${serial}`;
export const serial = (n: number) => `MON-${String(n).padStart(2, "0")}`;

/** Vital signs that score 0 points each. */
export const NORMAL: Record<VitalParameter, number> = {
  respirationRate: 16, oxygenSaturation: 97, systolicBP: 125, pulse: 72, temperature: 37.0,
};

export interface World {
  clock: ManualClock;
  db: Db;
  services: Services;
  actor: (id: string) => Actor;
  monitorId: (n: number) => string;
  admit: (bed: number, opts?: Partial<AdmitOptions>) => Admission;
  send: (monitor: number, vitals?: Partial<Record<VitalParameter, number>>, at?: Date) => void;
  observe: (admissionId: string, consciousness: Consciousness, oxygen: boolean, by?: string) => void;
  checkIn: (userId: string, which?: "current" | "next") => void;
}

export interface AdmitOptions {
  monitor: number;
  patientNumber: string;
  familyName: string;
  givenName: string;
  dateOfBirth: string;
  pregnant: boolean;
  consciousness: Consciousness;
  supplementalOxygen: boolean;
  by: string;
}

/** A ward with 6 users and 24 registered monitors, no patients; time stands still until the test moves it. */
export function world(start: Date = T0, db: Db = new Db(":memory:")): World {
  const clock = new ManualClock(start);
  const services = createServices(db, clock);
  const store = services.ctx.store;
  if (!store.wards.first()) {
    store.wards.insert(WARD);
    for (const u of USERS) {
      store.users.insert({ ...u, active: true, passwordHash: hashPassword(PASSWORD, u.id), createdAt: start.toISOString() });
    }
    for (let i = 1; i <= 24; i++) services.monitors.register(null, serial(i), "Bedside monitor BM-5", key(serial(i)));
  }
  const actor = (id: string): Actor => {
    const u = store.users.byId(id)!;
    return { id: u.id, role: u.role, displayName: u.displayName };
  };
  const monitorId = (n: number) => store.monitors.bySerial(serial(n))!.id;
  const w: World = {
    clock, db, services, actor, monitorId,
    admit: (bed, o = {}) =>
      services.admissions.admit(actor(o.by ?? "u-lea"), {
        bed,
        patientNumber: o.patientNumber ?? String(1000000 + bed),
        familyName: o.familyName ?? `Patient${bed}`,
        givenName: o.givenName ?? "Test",
        dateOfBirth: o.dateOfBirth ?? "1950-05-05",
        pregnant: o.pregnant ?? false,
        monitorId: monitorId(o.monitor ?? bed),
        consciousness: o.consciousness ?? "alert",
        supplementalOxygen: o.supplementalOxygen ?? false,
      }),
    send: (monitor, vitals = {}, at = clock.now()) => {
      const all = { ...NORMAL, ...vitals };
      services.scoring.ingest(
        key(serial(monitor)),
        (Object.keys(all) as VitalParameter[]).map((p) => ({ parameter: p, value: all[p], measuredAt: at.toISOString() })),
      );
    },
    observe: (admissionId, consciousness, oxygen, by = "u-lea") => {
      services.scoring.recordObservation(actor(by), admissionId, consciousness, oxygen);
    },
    checkIn: (userId, which = "current") => {
      services.shifts.checkIn(actor(userId), which);
    },
  };
  return w;
}

/** Vital signs giving a total NEWS2 of 6: RR 23 (2), SpO₂ 92 (2), HR 112 (2). */
export const SCORE_6 = { respirationRate: 23, oxygenSaturation: 92, pulse: 112 };
/** Vital signs giving 7: SCORE_6 plus temperature 38.5 (1). */
export const SCORE_7 = { ...SCORE_6, temperature: 38.5 };
/** A red score: systolic BP 89 scores 3, total 3. */
export const RED_SCORE = { systolicBP: 89 };
