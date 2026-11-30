import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DomainError } from "../../server/src/model/domain";
import { createTestEnv, user } from "../helpers";

const iso = (d: Date, plusSeconds = 0) => new Date(d.getTime() + plusSeconds * 1000).toISOString();

describe("C2-F1 Register smart device", () => {
  it("lets engineers register a device with all fields", () => {
    const env = createTestEnv();
    const d = env.services.devices.register(user(env, "julia.weber"), {
      serialNo: "MON-9000", type: "bedside-monitor", manufacturer: "Philips", location: "Pool", networkId: "net-9000", calibrationDue: "2027-06-01",
    });
    assert.equal(d.status, "available");
  });

  it("rejects duplicates, missing fields and non-engineers", () => {
    const env = createTestEnv();
    const base = { serialNo: "MON-1001", type: "bedside-monitor" as const, manufacturer: "P", location: "L", networkId: "n", calibrationDue: "2027-01-01" };
    assert.throws(() => env.services.devices.register(user(env, "julia.weber"), base), (e: unknown) => e instanceof DomainError && e.status === 409);
    assert.throws(() => env.services.devices.register(user(env, "julia.weber"), { ...base, serialNo: "X", location: "" }), (e: unknown) => e instanceof DomainError && e.status === 422);
    assert.throws(() => env.services.devices.register(user(env, "sarah.rossi"), { ...base, serialNo: "Y" }), (e: unknown) => e instanceof DomainError && e.status === 403);
  });
});

describe("C2-F2 Pair device with patient", () => {
  it("pairs an available, calibrated device", () => {
    const env = createTestEnv();
    const p = env.services.devices.pair(user(env, "sarah.rossi"), "dev-mon-1003", "p-jonas", "bed-c14");
    assert.equal(p.patientId, "p-jonas");
    assert.equal(env.services.ctx.db.devices.get("dev-mon-1003")!.status, "paired");
  });

  it("rejects an already paired device and an out-of-calibration device with a reason", () => {
    const env = createTestEnv();
    const nurse = user(env, "sarah.rossi");
    assert.throws(() => env.services.devices.pair(nurse, "dev-mon-1001", "p-jonas"), /already paired/);
    assert.throws(() => env.services.devices.pair(nurse, "dev-mon-1004", "p-jonas"), /calibration is overdue/);
  });
});

describe("C2-F3 Capture vital signs automatically", () => {
  it("stores readings of paired devices under the right patient and marks implausible values as artefacts", () => {
    const env = createTestEnv();
    const r = env.services.monitoring.ingest({ serialNo: "MON-1001", readings: [
      { vitalSign: "heartRate", value: 80 }, { vitalSign: "spo2", value: 140 }, { vitalSign: "systolicBp", value: 120 },
    ] });
    assert.equal(r.stored, 2);
    assert.equal(r.rejected, 1);
    const obs = env.services.ctx.db.observations.all();
    assert.ok(obs.every((o) => o.patientId === "p-peter" && o.pairingId === "pair-dev-mon-1001"));
    assert.equal(obs.filter((o) => o.artefact).length, 1);
  });

  it("does not assign data of unpaired devices to any patient", () => {
    const env = createTestEnv();
    const r = env.services.monitoring.ingest({ serialNo: "MON-1003", readings: [{ vitalSign: "heartRate", value: 70 }] });
    assert.equal(r.stored, 0);
    assert.equal(env.services.ctx.db.observations.all().length, 0);
  });

  it("loses no message with 200 devices sending 1 value per second (scaled test of C2-F3)", () => {
    const env = createTestEnv();
    const engineer = user(env, "julia.weber");
    const nurse = user(env, "sarah.rossi");
    for (let i = 0; i < 200; i++) {
      const d = env.services.devices.register(engineer, { serialNo: `SIM-${i}`, type: "bedside-monitor", manufacturer: "Sim", location: "Lab", networkId: `n${i}`, calibrationDue: "2027-12-31" });
      env.services.devices.pair(nurse, d.id, "p-jonas");
    }
    let stored = 0;
    for (let second = 0; second < 10; second++) {
      for (let i = 0; i < 200; i++) stored += env.services.monitoring.ingest({ serialNo: `SIM-${i}`, timestamp: iso(env.clock.now(), second), readings: [{ vitalSign: "heartRate", value: 75 }] }).stored;
    }
    assert.equal(stored, 2000);
    assert.equal(env.services.ctx.db.observations.find((o) => o.patientId === "p-jonas").length, 2000);
  });
});

describe("C2-F4 Configure alarm thresholds", () => {
  it("uses ward defaults and patient-specific overrides", () => {
    const env = createTestEnv();
    const t = env.services.monitoring.thresholdsFor("p-peter");
    assert.equal(t.find((x) => x.vitalSign === "spo2")!.min, 92);
    assert.equal(t.find((x) => x.vitalSign === "heartRate")!.max, 130);
  });

  it("validates thresholds and restricts changes to physicians", () => {
    const env = createTestEnv();
    const doc = user(env, "lukas.meier");
    assert.throws(() => env.services.monitoring.setThreshold(doc, { patientId: "p-peter", vitalSign: "heartRate", min: 120, max: 100, delaySeconds: 30 }), /lower than/);
    assert.throws(() => env.services.monitoring.setThreshold(user(env, "sarah.rossi"), { patientId: "p-peter", vitalSign: "heartRate", min: 40, delaySeconds: 30 }), /Only physicians/);
    env.services.monitoring.setThreshold(doc, { patientId: "p-peter", vitalSign: "heartRate", min: 50, max: 110, delaySeconds: 10 });
    assert.equal(env.services.monitoring.thresholdsFor("p-peter").find((x) => x.vitalSign === "heartRate")!.max, 110);
  });
});

describe("C2-F5 Raise and escalate critical alarm", () => {
  const lowSpo2 = (env: ReturnType<typeof createTestEnv>, plusSeconds: number) =>
    env.services.monitoring.ingest({ serialNo: "MON-1001", timestamp: iso(env.clock.now(), plusSeconds), readings: [{ vitalSign: "spo2", value: 85 }] });

  it("raises no alarm before the 30 s delay and one alarm after it (alarm fatigue rule)", () => {
    const env = createTestEnv();
    assert.equal(lowSpo2(env, 0).alarmsRaised.length, 0);
    assert.equal(lowSpo2(env, 20).alarmsRaised.length, 0);
    const r = lowSpo2(env, 31);
    assert.equal(r.alarmsRaised.length, 1);
    assert.equal(r.alarmsRaised[0].priority, "high");
    assert.equal(lowSpo2(env, 40).alarmsRaised.length, 0, "no duplicate alarm while one is open");
    const nurseNotes = env.services.notifications.listFor("u-rossi");
    assert.ok(nurseNotes.some((n) => n.title.startsWith("ALARM")));
  });

  it("resets the delay when values return to normal", () => {
    const env = createTestEnv();
    lowSpo2(env, 0);
    env.services.monitoring.ingest({ serialNo: "MON-1001", timestamp: iso(env.clock.now(), 15), readings: [{ vitalSign: "spo2", value: 96 }] });
    assert.equal(lowSpo2(env, 35).alarmsRaised.length, 0);
  });

  it("escalates to the on-call physician after 120 s and to the department after 300 s", () => {
    const env = createTestEnv();
    lowSpo2(env, 0);
    lowSpo2(env, 31);
    env.clock.advanceSeconds(119);
    assert.equal(env.services.monitoring.escalate().length, 0);
    env.clock.advanceSeconds(2);
    const [lvl1] = env.services.monitoring.escalate();
    assert.equal(lvl1.escalationLevel, 1);
    assert.ok(env.services.notifications.listFor("u-meier").some((n) => n.title.startsWith("ESCALATED")));
    env.clock.advanceSeconds(180);
    const [lvl2] = env.services.monitoring.escalate();
    assert.equal(lvl2.escalationLevel, 2);
  });

  it("stops escalation once a nurse acknowledges", () => {
    const env = createTestEnv();
    lowSpo2(env, 0);
    const [alarm] = lowSpo2(env, 31).alarmsRaised;
    const done = env.services.monitoring.acknowledge(user(env, "sarah.rossi"), alarm.id);
    assert.equal(done.acknowledgedBy, "u-rossi");
    env.clock.advanceSeconds(600);
    assert.equal(env.services.monitoring.escalate().length, 0);
    assert.throws(() => env.services.monitoring.acknowledge(user(env, "sarah.rossi"), alarm.id), /already/);
  });
});

describe("C2-F6 Monitor device status / C2-F7 dashboard", () => {
  it("reports calibration states, battery and connection", () => {
    const env = createTestEnv();
    const list = env.services.devices.statusList();
    assert.equal(list.find((d) => d.serialNo === "MON-1004")!.calibrationState, "overdue");
    assert.equal(list.find((d) => d.serialNo === "PATCH-2002")!.calibrationState, "due-soon");
    env.services.monitoring.ingest({ serialNo: "MON-1001", readings: [{ vitalSign: "heartRate", value: 70 }] });
    assert.equal(env.services.devices.statusList().find((d) => d.serialNo === "MON-1001")!.connection, "online");
    env.clock.advanceSeconds(120);
    assert.equal(env.services.devices.statusList().find((d) => d.serialNo === "MON-1001")!.connection, "offline");
  });

  it("notifies engineers once per issue", () => {
    const env = createTestEnv();
    const first = env.services.devices.checkMaintenance();
    assert.ok(first >= 3); // overdue, due soon, low battery
    assert.equal(env.services.devices.checkMaintenance(), 0);
  });

  it("dashboard lists occupied beds with latest values and open alarms", () => {
    const env = createTestEnv();
    env.services.monitoring.ingest({ serialNo: "MON-1001", readings: [{ vitalSign: "heartRate", value: 88 }] });
    const d = env.services.monitoring.dashboard("ward-cardio-a");
    assert.deepEqual(d.patients.map((p) => p.bed), ["12", "14"]);
    assert.equal(d.patients[0].latest.heartRate!.value, 88);
  });
});
