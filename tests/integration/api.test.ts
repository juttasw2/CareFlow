import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import request from "supertest";
import { createTestEnv, DEVICE_KEY, loginAgent, percentile } from "../helpers";

describe("C4-F1 Authentication (HTTP)", () => {
  it("rejects wrong passwords and never returns password hashes", async () => {
    const env = createTestEnv();
    const bad = await request(env.app).post("/api/auth/login").send({ username: "anna.keller", password: "wrong" });
    assert.equal(bad.status, 401);
    const ok = await request(env.app).post("/api/auth/login").send({ username: "anna.keller", password: "careflow" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.passwordHash, undefined);
    const cookie = String(ok.headers["set-cookie"]);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const expires = new Date(/Expires=([^;]+)/i.exec(cookie)![1]).getTime();
    const minutes = (expires - Date.now()) / 60_000;
    assert.ok(minutes > 9 && minutes <= 10, `session expires after 10 min of inactivity (got ${minutes.toFixed(1)})`);
  });

  it("requires a session for API calls and ends it on logout", async () => {
    const env = createTestEnv();
    assert.equal((await request(env.app).get("/api/auth/me")).status, 401);
    const agent = await loginAgent(env, "sarah.rossi");
    assert.equal((await agent.get("/api/auth/me")).body.user.role, "nurse");
    await agent.post("/api/auth/logout");
    assert.equal((await agent.get("/api/auth/me")).status, 401);
  });
});

describe("C4-F2 Role-based access (HTTP)", () => {
  it("returns 403 for functions outside the role", async () => {
    const env = createTestEnv();
    const anna = await loginAgent(env, "anna.keller");
    assert.equal((await anna.get("/api/audit")).status, 403);
    assert.equal((await anna.get("/api/patients")).status, 403);
    assert.equal((await anna.get("/api/patients/p-peter")).status, 403);
    const julia = await loginAgent(env, "julia.weber");
    assert.equal((await julia.get("/api/patients/p-peter")).status, 403);
    assert.equal((await julia.post("/api/devices/dev-mon-1003/pair").send({ patientId: "p-peter" })).status, 403);
    const lea = await loginAgent(env, "lea.fischer");
    assert.equal((await lea.get("/api/wards/ward-cardio-a/dashboard")).status, 403);
  });
});

describe("C1 Booking flow (HTTP)", () => {
  it("C1-F3: of two concurrent bookings for the same slot exactly one is confirmed", async () => {
    const env = createTestEnv();
    const anna = await loginAgent(env, "anna.keller");
    const marco = await loginAgent(env, "marco.bianchi");
    const [a, b] = await Promise.all([
      anna.post("/api/appointments").send({ slotId: "slot-7", type: "follow-up" }),
      marco.post("/api/appointments").send({ slotId: "slot-7", patientId: "p-peter", type: "consultation" }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    const loser = a.status === 409 ? a : b;
    assert.equal(loser.body.details.alternatives.length, 3);
    assert.equal(env.services.ctx.db.appointments.find((x) => x.slotId === "slot-7" && x.status === "booked").length, 1);
  });

  it("patients see only their own appointments and can reschedule", async () => {
    const env = createTestEnv();
    const anna = await loginAgent(env, "anna.keller");
    const list = await anna.get("/api/appointments");
    assert.deepEqual(list.body.map((a: { patientId: string }) => a.patientId), ["p-anna"]);
    const moved = await anna.post("/api/appointments/appt-1/reschedule").send({ slotId: "slot-20" });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.slotId, "slot-20");
  });

  it("validates input", async () => {
    const env = createTestEnv();
    const anna = await loginAgent(env, "anna.keller");
    assert.equal((await anna.post("/api/appointments").send({})).status, 422);
    assert.equal((await anna.post("/api/appointments").send({ slotId: "nope" })).status, 404);
    const broken = await anna.post("/api/appointments").set("Content-Type", "application/json").send("{bad json");
    assert.equal(broken.status, 400);
  });
});

describe("C2 Device gateway and alarms (HTTP)", () => {
  it("accepts device data only with the gateway key", async () => {
    const env = createTestEnv();
    const body = { serialNo: "MON-1001", readings: [{ vitalSign: "heartRate", value: 77 }] };
    assert.equal((await request(env.app).post("/api/device-data").send(body)).status, 401);
    const ok = await request(env.app).post("/api/device-data").set("x-device-key", DEVICE_KEY).send(body);
    assert.equal(ok.status, 202);
    assert.equal(ok.body.stored, 1);
  });

  it("NF-P1: a critical alarm is visible on the ward dashboard within 3 s (500 devices connected)", async () => {
    const env = createTestEnv();
    const engineer = env.services.ctx.db.users.get("u-weber")!;
    const nurse = env.services.ctx.db.users.get("u-rossi")!;
    for (let i = 0; i < 496; i++) {
      const d = env.services.devices.register(engineer, { serialNo: `LOAD-${i}`, type: "bedside-monitor", manufacturer: "Sim", location: "Lab", networkId: `l${i}`, calibrationDue: "2027-12-31" });
      env.services.devices.pair(nurse, d.id, "p-jonas");
    }
    const server = env.app.listen(0);
    after(() => server.close());
    const gateway = request(server);
    // background load: one value per device, sent in batches of 50 concurrent requests
    for (let b = 0; b < 496; b += 50) {
      await Promise.all(Array.from({ length: Math.min(50, 496 - b) }, (_, k) => gateway.post("/api/device-data").set("x-device-key", DEVICE_KEY)
        .send({ serialNo: `LOAD-${b + k}`, readings: [{ vitalSign: "heartRate", value: 72 }] })));
    }

    const sarahAgent = await loginAgent(env, "sarah.rossi");
    const t0 = env.clock.now().getTime();
    await gateway.post("/api/device-data").set("x-device-key", DEVICE_KEY)
      .send({ serialNo: "MON-1001", timestamp: new Date(t0).toISOString(), readings: [{ vitalSign: "spo2", value: 84 }] });
    const start = performance.now();
    await gateway.post("/api/device-data").set("x-device-key", DEVICE_KEY)
      .send({ serialNo: "MON-1001", timestamp: new Date(t0 + 31_000).toISOString(), readings: [{ vitalSign: "spo2", value: 84 }] });
    const dash = await sarahAgent.get("/api/wards/ward-cardio-a/dashboard");
    const latencyMs = performance.now() - start;
    assert.equal(dash.body.alarms.length, 1);
    assert.equal(dash.body.alarms[0].vitalSign, "spo2");
    assert.ok(latencyMs < 3000, `alarm latency ${latencyMs.toFixed(0)} ms`);
    console.log(`  NF-P1 measured alarm latency: ${latencyMs.toFixed(0)} ms`);
  });

  it("C2-F5: nurse acknowledges an alarm via the API", async () => {
    const env = createTestEnv();
    const t0 = env.clock.now().getTime();
    for (const dt of [0, 35_000]) {
      await request(env.app).post("/api/device-data").set("x-device-key", DEVICE_KEY)
        .send({ serialNo: "MON-1005", timestamp: new Date(t0 + dt).toISOString(), readings: [{ vitalSign: "heartRate", value: 160 }] });
    }
    const sarah = await loginAgent(env, "sarah.rossi");
    const [alarm] = (await sarah.get("/api/alarms?wardId=ward-cardio-a")).body;
    assert.equal(alarm.patientId, "p-jonas");
    assert.equal((await sarah.post(`/api/alarms/${alarm.id}/acknowledge`)).status, 200);
    assert.equal((await sarah.get("/api/alarms?wardId=ward-cardio-a")).body.length, 0);
  });
});

describe("C3/C4 Records, break-the-glass and audit (HTTP)", () => {
  it("scenario S5: emergency access is logged and visible to the patient and the DPO", async () => {
    const env = createTestEnv();
    const lea = await loginAgent(env, "lea.fischer");
    const denied = await lea.get("/api/patients/p-anna");
    assert.equal(denied.status, 403);
    assert.equal(denied.body.details.code, "BREAK_THE_GLASS_AVAILABLE");
    assert.equal((await lea.post("/api/patients/p-anna/emergency-access").send({ reason: "Patient collapsed, unresponsive" })).status, 201);
    const rec = await lea.get("/api/patients/p-anna");
    assert.equal(rec.status, 200);
    assert.equal(rec.body.accessBasis, "break-the-glass");
    assert.deepEqual(rec.body.hiddenSections, ["psychiatry"]);

    const anna = await loginAgent(env, "anna.keller");
    const log = (await anna.get("/api/me/access-log")).body;
    assert.ok(log.some((e: { action: string; who: string }) => e.action === "break-the-glass" && e.who === "Lea Fischer"));

    const dpo = await loginAgent(env, "thomas.frei");
    const report = (await dpo.get("/api/audit/report")).body;
    assert.equal(report.breakTheGlass.length, 1);
    assert.equal(report.breakTheGlass[0].patientName, "Anna Keller");
    assert.deepEqual((await dpo.get("/api/audit/verify")).body.valid, true);
  });

  it("scenario S4: transfer from ED to cardiology end to end", async () => {
    const env = createTestEnv();
    const nina = await loginAgent(env, "nina.huber");
    const sarah = await loginAgent(env, "sarah.rossi");
    const t = (await nina.post("/api/transfers").send({ patientId: "p-maria", toDepartmentId: "dep-cardio", reason: "NSTEMI confirmed" })).body;
    assert.equal(t.status, "requested");
    assert.ok((await sarah.get("/api/notifications")).body.some((n: { title: string }) => n.title === "Transfer request"));
    assert.equal((await sarah.get(`/api/transfers/${t.id}/summary`)).body.mainDiagnosis, "Suspected NSTEMI");
    assert.equal((await sarah.post(`/api/transfers/${t.id}/accept`).send({ bedId: "bed-c11" })).status, 200);
    assert.equal((await nina.post(`/api/transfers/${t.id}/depart`)).status, 200);
    const done = await sarah.post(`/api/transfers/${t.id}/arrive`);
    assert.equal(done.body.status, "completed");
    assert.equal((await nina.get("/api/patients/p-maria")).status, 403, "the ED team lost access after the transfer");
  });

  it("C4-F6: the patient downloads a JSON export", async () => {
    const env = createTestEnv();
    const anna = await loginAgent(env, "anna.keller");
    const res = await anna.get("/api/me/export");
    assert.equal(res.status, 200);
    assert.match(String(res.headers["content-disposition"]), /attachment/);
    assert.equal(res.body.patient.id, "p-anna");
  });
});

describe("Non-functional requirements (HTTP)", () => {
  it("NF-P2: 95 % of 1,000 slot searches complete within 2 s (50 concurrent clients)", async () => {
    const env = createTestEnv();
    const agent = await loginAgent(env, "anna.keller");
    const durations: number[] = [];
    const worker = async (n: number) => {
      for (let i = 0; i < n; i++) {
        const start = performance.now();
        const res = await agent.get("/api/slots?departmentId=dep-cardio");
        durations.push(performance.now() - start);
        assert.equal(res.status, 200);
      }
    };
    await Promise.all(Array.from({ length: 50 }, () => worker(20)));
    const p95 = percentile(durations, 95);
    console.log(`  NF-P2 p95 = ${p95.toFixed(0)} ms over ${durations.length} requests`);
    assert.equal(durations.length, 1000);
    assert.ok(p95 < 2000, `p95 ${p95} ms`);
  });

  it("NF-S1/NF-S3: security headers are set and internals are not exposed", async () => {
    const env = createTestEnv();
    const res = await request(env.app).get("/api/auth/me");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.match(String(res.headers["content-security-policy"]), /default-src 'self'/);
    assert.equal(res.headers["x-powered-by"], undefined);
    const unknown = await request(env.app).get("/api/does-not-exist");
    assert.equal(unknown.status, 404);
    assert.deepEqual(Object.keys(unknown.body).sort(), ["error"], "no stack traces or internals");
  });

  it("serves the web client", async () => {
    const env = createTestEnv();
    const res = await request(env.app).get("/");
    assert.equal(res.status, 200);
    assert.match(res.text, /<title>CareFlow<\/title>/);
  });
});
