/**
 * Builds the demo state for each scenario by replaying the night through the real services:
 * readings go through the monitor API logic (C1-F3), scores are calculated (C1-F5), alarms raise
 * and escalate by the same rules as live (C2-F2 to C2-F4). The scripted parts are what people do:
 * admitting Paul, acknowledging, closing with notes, handover remarks and confirmations.
 */
import { addDays, isoDate, makeShift, nextShift, previousShift, shiftAt, wardParts, wardTimeToDate, type Shift } from "../../../shared/time";
import type { AccessAction, AlarmPriority } from "../../../shared/types";
import type { Actor, Alarm } from "../model";
import { hashPassword } from "../services/auth";
import type { SystemClock } from "../services/context";
import type { Services } from "../services";
import {
  DEMO_PASSWORD, demoApiKey, HISTORY_CLOSING_NOTES, HISTORY_PATIENTS, NOTES, PATIENTS, prng, readingsAt, USERS, vitalsAt, WARD,
  type StoryPatient,
} from "./story";

export type SceneId = "S1" | "S2" | "S3" | "S4";

export const SCENES: { id: SceneId; title: string; minute: number; description: string }[] = [
  { id: "S1", title: "Admission", minute: -272, description: "19:28. Léa admits Paul Rochat to bed 7 and assigns monitor MON-07. His NEWS2 appears within seconds." },
  { id: "S2", title: "Alarm and escalation", minute: 159.5, description: "02:39. Paul deteriorates at 02:40. Nobody acknowledges within 10 minutes, so Dr. Weber is alerted on his phone." },
  { id: "S3", title: "Handover", minute: 400, description: "06:40. Léa adds her remarks; Nadia, on the early shift, confirms each patient." },
  { id: "S4", title: "Data protection request", minute: 840, description: "Next day 14:00. Paul has gone home. Thomas exports who opened his data." },
];

const REPLAY_START = -1290; // 02:30 on D-1, so every patient has 24 hours of trend at 02:40
const GRID = 5; // minutes between replayed readings

/** The story day D is the real local date, so the night shown is last night. */
export function storyDay(realNow: Date): string {
  return isoDate(wardParts(realNow));
}

export function storyTime(day: string, minute: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(wardTimeToDate(y, m, d).getTime() + minute * 60_000);
}

export function storyMinute(day: string, t: Date): number {
  return (t.getTime() - storyTime(day, 0).getTime()) / 60_000;
}

interface Ev { at: number; order: number; run: () => void }

/** Earliest and latest story minute the demo can be set to. */
export const STORY_RANGE = { min: REPLAY_START + GRID, max: 2 * 1440 };

export function buildScene(services: Services, clock: SystemClock, scene: SceneId, day: string): void {
  buildStory(services, clock, SCENES.find((s) => s.id === scene)!.minute, day);
}

/**
 * Rebuilds the ward as it is at story minute `end` (minutes from 00:00 on the story day D) and
 * stops the story clock there: time only moves when the presenter moves it.
 */
export function buildStory(services: Services, clock: SystemClock, end: number, day: string): void {
  const { ctx } = services;
  const store = ctx.store;
  const T = (m: number) => storyTime(day, m);
  const actorOf = (id: string): Actor => {
    const u = store.users.byId(id)!;
    return { id: u.id, role: u.role, displayName: u.displayName };
  };
  const admissionOf = (p: StoryPatient) => store.admissions.activeInBed(WARD.id, p.bed);
  const patient = (key: string) => PATIENTS.find((p) => p.key === key)!;
  const log = (userId: string, keys: string[], action: AccessAction, what: string) => {
    for (const k of keys) {
      const adm = admissionOf(patient(k));
      if (adm) services.accessLog.record(actorOf(userId), adm.patientId, action, what);
    }
  };
  const admittedKeys = () => PATIENTS.filter((p) => admissionOf(p)).map((p) => p.key);

  ctx.events.muted = true;
  clock.freezeAt(T(-40 * 1440));
  try {
    store.db.reset();
    store.tx(() => {
      store.wards.insert(WARD);
      for (const u of USERS) {
        store.users.insert({
          id: u.id, username: u.username, displayName: u.displayName, role: u.role, active: u.active ?? true,
          passwordHash: hashPassword(DEMO_PASSWORD, u.username), createdAt: T(-400 * 1440).toISOString(),
        });
      }
      const thomas = actorOf("u-thomas");
      for (let i = 1; i <= 24; i++) {
        const serial = `MON-${String(i).padStart(2, "0")}`;
        services.monitors.register(thomas, serial, i % 3 === 0 ? "Bedside monitor BM-7" : "Bedside monitor BM-5", demoApiKey(serial));
      }
      const m19 = store.monitors.bySerial("MON-19")!;
      store.monitors.setActive(m19.id, false); // in repair
      history(services, day);

      // Night shift D-2 → D-1: Léa and Dr. Weber.
      const nightBefore = makeShift("night", addDays(day, -2));
      checkIn("u-lea", nightBefore, -1450);
      checkIn("u-weber", nightBefore, -1445);

      // Patients already on the ward when the replay starts.
      for (const p of PATIENTS.filter((x) => x.admittedAt < REPLAY_START)) admit(p);
    });

    function checkIn(userId: string, shift: Shift, minute: number) {
      const u = store.users.byId(userId)!;
      store.checkIns.insert({ id: ctx.newId(), userId, wardId: WARD.id, shiftKey: shift.key, role: u.role, checkedInAt: T(minute).toISOString() });
    }

    function admit(p: StoryPatient) {
      clock.freezeAt(T(p.admittedAt));
      const monitor = store.monitors.bySerial(p.monitor)!;
      const adm = services.admissions.admit(actorOf(p.admittedBy), {
        bed: p.bed, patientNumber: p.patientNumber, familyName: p.familyName, givenName: p.givenName, dateOfBirth: p.dateOfBirth,
        pregnant: false, monitorId: monitor.id, consciousness: p.consciousness, supplementalOxygen: p.oxygen,
      });
      services.accessLog.record(actorOf(p.admittedBy), adm.patientId, "create", "Admission and monitor assignment");
    }

    /** Minute at which the deterioration of a patient was treated: the doctor closed the alarm. */
    function treatedAt(p: StoryPatient): number | null {
      if (!p.afterTreatment) return null;
      const adm = admissionOf(p);
      if (!adm) return null;
      const from = T(p.afterTreatment.deteriorationFrom).toISOString();
      const closed = store.alarms.forAdmission(adm.id).filter((a: Alarm) => a.raisedAt >= from && a.closedAt).map((a) => a.closedAt!).sort()[0];
      return closed ? storyMinute(day, new Date(closed)) : null;
    }

    const events: Ev[] = [];
    const at = (minute: number, run: () => void, order = 2) => events.push({ at: minute, order, run });

    for (let m = REPLAY_START; m <= end; m += GRID) {
      at(m, () => {
        for (const p of PATIENTS) {
          const adm = admissionOf(p);
          if (!adm || !store.assignments.activeForAdmission(adm.id)) continue;
          const vitals = vitalsAt(p, m, treatedAt(p));
          services.scoring.ingest(demoApiKey(p.monitor), readingsAt(p.key, vitals, T(m)));
        }
      }, 0);
      at(m, () => services.tick(), 1);
    }

    const ack = (userId: string, key: string) => {
      const a = store.alarms.openFor(admissionOf(patient(key))!.id)!;
      services.alarms.acknowledge(actorOf(userId), a.id);
      log(userId, [key], "change", "Alarm acknowledged");
    };
    const close = (userId: string, key: string, note: string) => {
      const a = store.alarms.openFor(admissionOf(patient(key))!.id)!;
      services.alarms.close(actorOf(userId), a.id, note);
      log(userId, [key], "change", "Alarm closed with note");
    };
    const note = (userId: string, key: string, text: string) => {
      services.admissions.addNote(actorOf(userId), admissionOf(patient(key))!.id, text);
      log(userId, [key], "change", "Note");
    };
    const observe = (userId: string, key: string, oxygen?: boolean) => {
      const p = patient(key);
      const adm = admissionOf(p)!;
      const last = store.observations.latest(adm.id, ctx.clock.now().toISOString());
      services.scoring.recordObservation(actorOf(userId), adm.id, p.consciousness, oxygen ?? last?.supplementalOxygen ?? p.oxygen);
      log(userId, [key], "change", "Manual observation");
    };
    const round = (userId: string) => admittedKeys().forEach((k) => observe(userId, k));
    const handoverItems = (shift: Shift) => {
      const h = store.handovers.byFromShift(WARD.id, shift.key);
      return h ? store.handoverItems.forHandover(h.id) : [];
    };
    const remark = (userId: string, shift: Shift, key: string, text: string) => {
      const adm = admissionOf(patient(key));
      const item = handoverItems(shift).find((i) => i.admissionId === adm?.id);
      if (item) {
        services.handover.remark(actorOf(userId), item.id, text);
        log(userId, [key], "change", "Handover remark");
      }
    };
    const confirmAll = (userId: string, shift: Shift, startMinute: number, late: Record<string, number> = {}) => {
      const items = handoverItems(shift).map((i) => ({ i, bed: store.admissions.byId(i.admissionId)!.bed })).sort((a, b) => a.bed - b.bed);
      items.forEach(({ i, bed }, n) => {
        const p = PATIENTS.find((x) => x.bed === bed);
        const minute = p && late[p.key] !== undefined ? late[p.key] : startMinute + n;
        at(minute, () => {
          services.handover.confirm(actorOf(userId), i.id);
          if (p) log(userId, [p.key], "change", "Handover confirmed");
        }, 3);
      });
    };
    const shiftOf = (minute: number) => shiftAt(T(minute));
    const view = (userId: string, keys: string[] | "all", what: string) => log(userId, keys === "all" ? admittedKeys() : keys, "view", what);

    // D-1 morning: handover night → early (generated at 06:30 by the scheduler)
    at(-1045, () => remark("u-lea", shiftOf(-1045), "zbinden", NOTES.zbindenRemark));
    at(-1040, () => { services.shifts.checkIn(actorOf("u-nadia"), "next"); });
    at(-1025, () => { services.shifts.checkIn(actorOf("u-keller"), "next"); });
    at(-1022, () => { view("u-nadia", "all", "Handover summary"); confirmAll("u-nadia", previousShift(shiftOf(-1018)), -1018); });
    at(-1000, () => view("u-nadia", "all", "Ward dashboard"));
    at(-720, () => round("u-nadia"));
    // D-1 afternoon: early → late, one confirmation comes late
    at(-550, () => { services.shifts.checkIn(actorOf("u-marc"), "next"); });
    at(-545, () => { services.shifts.checkIn(actorOf("u-keller"), "next"); });
    at(-538, () => { view("u-marc", "all", "Handover summary"); confirmAll("u-marc", previousShift(shiftOf(-538)), -535, { morel: -498 }); });
    // S1: Paul is admitted at 19:30. The A1 scenario has Léa (a night nurse) admit him, so she
    // comes in at 19:00 to help the late shift with the evening admissions and stays for the night.
    at(-300, () => { services.shifts.checkIn(actorOf("u-lea"), "current"); });
    at(-270, () => {
      admit(patient("rochat"));
      view("u-lea", ["rochat"], "Patient record");
    }, -1);
    at(-240, () => round("u-marc"));
    // D-1 evening: late → night
    at(-85, () => remark("u-marc", shiftOf(-85), "rochat", NOTES.paulAdmitRemark));
    at(-70, () => { services.shifts.checkIn(actorOf("u-lea"), "next"); });
    at(-62, () => { services.shifts.checkIn(actorOf("u-weber"), "next"); });
    at(-58, () => { view("u-lea", "all", "Handover summary"); confirmAll("u-lea", previousShift(shiftOf(-58)), -56); });
    at(-45, () => view("u-lea", "all", "Ward dashboard"));
    // The night (S2)
    at(0, () => round("u-lea"));
    at(91, () => view("u-lea", ["dubois"], "Patient record"));
    at(93, () => ack("u-lea", "dubois"));
    at(112, () => view("u-weber", ["dubois"], "Trend"));
    at(135, () => note("u-lea", "rochat", NOTES.paulRestless));
    at(140, () => note("u-weber", "dubois", NOTES.duboisReview));
    at(161, () => view("u-lea", "all", "Ward dashboard"));
    at(158, () => { view("u-lea", ["bernasconi"], "Patient record"); ack("u-lea", "bernasconi"); });
    at(171, () => { view("u-weber", ["rochat"], "Escalation"); view("u-weber", ["rochat"], "Trend"); });
    at(180, () => close("u-lea", "bernasconi", NOTES.bernasconiClose));
    at(185, () => close("u-weber", "rochat", NOTES.paulClose));
    at(190, () => { view("u-lea", ["rochat"], "Patient record"); observe("u-lea", "rochat", true); });
    at(195, () => note("u-lea", "morel", NOTES.morelProbe));
    at(240, () => round("u-lea"));
    at(245, () => close("u-weber", "dubois", NOTES.duboisClose));
    at(330, () => note("u-lea", "rochat", NOTES.paulSleep));
    // Morning handover (S3)
    at(395, () => { services.shifts.checkIn(actorOf("u-nadia"), "next"); });
    at(396, () => remark("u-lea", shiftOf(396), "dubois", NOTES.duboisRemark));
    at(397, () => remark("u-lea", shiftOf(397), "bernasconi", NOTES.bernasconiRemark));
    at(405, () => remark("u-lea", shiftOf(405), "rochat", NOTES.paulRemark));
    at(415, () => { services.shifts.checkIn(actorOf("u-keller"), "next"); });
    at(418, () => { view("u-nadia", "all", "Handover summary"); confirmAll("u-nadia", previousShift(shiftOf(420)), 421); });
    at(432, () => view("u-nadia", "all", "Ward dashboard"));
    at(510, () => view("u-keller", ["rochat"], "Trend"));
    at(550, () => view("u-andrea", ["rochat"], "Patient record"));
    at(688, () => view("u-nadia", ["rochat"], "Patient record"));
    at(690, () => {
      const adm = admissionOf(patient("rochat"))!;
      services.admissions.discharge(actorOf("u-nadia"), adm.id);
      services.accessLog.record(actorOf("u-nadia"), adm.patientId, "change", "Discharge");
    });
    at(700, () => round("u-nadia"));

    // Run the timeline in one transaction: one write to disk instead of one per event, so the
    // presentation moves to a step quickly. Events scheduled while running (confirmations) are
    // merged in order.
    const byTime = (a: Ev, b: Ev) => a.at - b.at || a.order - b.order;
    store.tx(() => {
      const queue = events.filter((e) => e.at <= end).sort(byTime);
      let known = events.length;
      while (queue.length > 0) {
        const next = queue.shift()!;
        clock.freezeAt(T(next.at));
        next.run();
        if (events.length > known) {
          queue.push(...events.slice(known).filter((e) => e.at <= end));
          queue.sort(byTime);
          known = events.length;
        }
      }
    });
  } finally {
    clock.freezeAt(T(end));
    ctx.events.muted = false;
  }
}

/** Two weeks of earlier alarms and handovers on the ward, so the ward report (C3-F4) has data to compare. */
function history(services: Services, day: string) {
  const { ctx } = services;
  const store = ctx.store;
  const rnd = prng(20261206);
  const T = (m: number) => storyTime(day, m);
  const admissions = HISTORY_PATIENTS.map((h, i) => {
    const patientId = ctx.newId();
    store.patients.insert({ id: patientId, patientNumber: h.patientNumber, familyName: h.familyName, givenName: h.givenName, dateOfBirth: h.dateOfBirth, pregnant: false });
    const id = ctx.newId();
    store.admissions.insert({
      id, patientId, wardId: WARD.id, bed: h.bed, admittedAt: T(-15 * 1440 + i * 47).toISOString(), admittedBy: "u-nadia",
      dischargedAt: T(-1440 + 300).toISOString(), dischargedBy: "u-nadia", alarmSuppressedLevel: 0,
    });
    return id;
  });
  const nurseOf = { night: "u-lea", early: "u-nadia", late: "u-marc" } as const;
  const doctorOf = (s: Shift) => (s.name === "night" ? "u-weber" : "u-keller");
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const TRIGGERS: Record<string, { total: number; red: boolean; summary: string }[]> = {
    medium: [
      { total: 5, red: false, summary: "RR 22 (2), SpO₂ 94 (1), HR 95 (1), Temp 38.3 (1)" },
      { total: 6, red: false, summary: "RR 23 (2), SpO₂ 93 (2), HR 112 (2)" },
      { total: 3, red: true, summary: "BP 88 (3)" },
      { total: 4, red: true, summary: "SpO₂ 91 (3), HR 92 (1)" },
      { total: 5, red: false, summary: "HR 118 (2), BP 98 (2), Temp 38.2 (1)" },
    ],
    high: [
      { total: 7, red: true, summary: "RR 25 (3), SpO₂ 93 (2), HR 115 (2)" },
      { total: 8, red: true, summary: "RR 26 (3), SpO₂ 91 (3), HR 105 (1), Temp 38.6 (1)" },
    ],
  };

  for (let d = -14; d <= -2; d++) {
    const count = 1 + Math.floor(rnd() * 3);
    const minutes = Array.from({ length: count }, () => Math.floor(rnd() * 1440)).sort((a, b) => a - b);
    for (const mod of minutes) {
      const raised = T(d * 1440 + mod);
      const shift = shiftAt(raised);
      const priority: AlarmPriority = rnd() < 0.2 ? "high" : "medium";
      const trig = pick(TRIGGERS[priority]);
      const ackDelay = priority === "high" ? 1 + rnd() * 4 : rnd() < 0.12 ? 10.5 + rnd() * 6 : 1 + rnd() * 8.5;
      const escalated = priority === "high" || ackDelay > 10;
      const ackAt = new Date(raised.getTime() + ackDelay * 60_000);
      const closedAt = new Date(ackAt.getTime() + (10 + rnd() * 40) * 60_000);
      const closedByDoctor = escalated && rnd() < 0.6;
      store.alarms.insert({
        id: ctx.newId(), admissionId: pick(admissions), scoreId: null, priority, state: "closed", raisedAt: raised.toISOString(),
        triggerTotal: trig.total, triggerRedScore: trig.red, triggerSummary: trig.summary, priorityRaisedAt: null,
        acknowledgedAt: ackAt.toISOString(), acknowledgedBy: nurseOf[shift.name],
        escalatedAt: escalated ? new Date(raised.getTime() + (priority === "high" ? 0 : 10 * 60_000)).toISOString() : null,
        escalatedTo: escalated ? doctorOf(shift) : null,
        closedAt: closedAt.toISOString(), closedBy: closedByDoctor ? doctorOf(shift) : nurseOf[shift.name], closingNote: pick(HISTORY_CLOSING_NOTES),
      });
    }
  }

  // Handovers into every shift from D-14 07:00 to D-2 23:00 for the six earlier patients.
  let to = makeShift("early", addDays(day, -14));
  const last = makeShift("night", addDays(day, -2));
  while (to.start <= last.start) {
    const from = previousShift(to);
    const hId = ctx.newId();
    const start = new Date(to.start).getTime();
    let completed = start;
    const items = admissions.map((admissionId) => {
      const late = rnd() < 0.07;
      const confirmedAt = start + (late ? 32 + rnd() * 40 : 2 + rnd() * 22) * 60_000;
      completed = Math.max(completed, confirmedAt);
      return { admissionId, confirmedAt };
    });
    store.handovers.insert({ id: hId, wardId: WARD.id, fromShift: from.key, toShift: to.key, createdAt: new Date(start - 30 * 60_000).toISOString(), completedAt: new Date(completed).toISOString() });
    for (const it of items) {
      store.handoverItems.insert({
        id: ctx.newId(), handoverId: hId, admissionId: it.admissionId, outgoingNurse: nurseOf[from.name], remark: "", remarkBy: null, remarkAt: null,
        confirmedBy: nurseOf[to.name], confirmedAt: new Date(it.confirmedAt).toISOString(), flaggedAt: null,
      });
    }
    to = nextShift(to);
  }
}
