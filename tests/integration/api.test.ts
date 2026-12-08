import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { key, PASSWORD, SCORE_6, serial } from "../helpers";
import { httpWorld } from "./http";

describe("C4-F1 Sign in (HTTP)", () => {
  it("signs in, returns the start page of the role and keeps the session in an HttpOnly cookie", async () => {
    const w = httpWorld();
    const res = await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal(res.body.startPage, "/ward");
    const cookie = String(res.headers["set-cookie"]);
    assert.match(cookie, /careflow\.sid=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const doctor = await request(w.http.app).post("/api/auth/login").send({ username: "weber", password: PASSWORD });
    assert.equal(doctor.body.startPage, "/escalations");
  });

  it("answers wrong credentials with 401 and a generic message, then 423 after 5 attempts", async () => {
    const w = httpWorld();
    const wrong = await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: "nope" });
    const unknown = await request(w.http.app).post("/api/auth/login").send({ username: "who", password: "nope" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error, unknown.body.error);
    for (let i = 0; i < 4; i++) await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: "nope" });
    const locked = await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: PASSWORD });
    assert.equal(locked.status, 423);
  });

  it("ends the session after 15 minutes without activity; automatic refreshes do not count as activity", async () => {
    const w = httpWorld();
    const lea = await w.login("lea");
    w.checkIn("u-lea");
    w.idle(10);
    assert.equal((await lea.get("/api/ward")).status, 200);
    w.idle(14);
    assert.equal((await lea.get("/api/ward").set("x-careflow-refresh", "1")).status, 200);
    w.idle(2);
    const expired = await lea.get("/api/ward").set("x-careflow-refresh", "1");
    assert.equal(expired.status, 401);
    assert.equal(expired.body.code, "session-expired");
    assert.equal((await lea.get("/api/ward")).body.code, "signed-out");
  });

  it("signs out", async () => {
    const w = httpWorld();
    const lea = await w.login("lea");
    await lea.post("/api/auth/logout");
    assert.equal((await lea.get("/api/auth/session")).status, 401);
  });
});

describe("C1-F1 Register monitor (HTTP)", () => {
  it("the administrator registers a monitor; the API key is shown once and then works for readings", async () => {
    const w = httpWorld();
    const thomas = await w.login("thomas");
    const res = await thomas.post("/api/monitors").send({ serialNumber: "mon-31", type: "Bedside monitor BM-5" });
    assert.equal(res.status, 200);
    assert.equal(res.body.serialNumber, "MON-31");
    assert.match(res.body.apiKey, /^\S{32,}$/);
    const list = await thomas.get("/api/monitors");
    assert.ok(!JSON.stringify(list.body).includes(res.body.apiKey), "the key is never listed again");
    assert.equal((await thomas.post("/api/monitors").send({ serialNumber: "MON-31", type: "x" })).status, 409);

    const nurse = await w.login("lea");
    const free = await nurse.get("/api/monitors/free");
    const monitorId = free.body.find((m: { serialNumber: string }) => m.serialNumber === "MON-31").id;
    const adm = await nurse.post("/api/admissions").send({
      bed: 9, patientNumber: "5551234", familyName: "Test", givenName: "Paula", dateOfBirth: "1960-01-01", pregnant: false, monitorId,
      consciousness: "alert", supplementalOxygen: false,
    });
    assert.equal(adm.status, 200);
    const sent = await request(w.http.app).post("/api/monitor/readings").set("x-api-key", res.body.apiKey).send({ parameter: "pulse", value: 88 });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.accepted, 1);
  });
});

describe("C1-F3 Receive vital signs (HTTP)", () => {
  it("maps the service errors to 401, 409 and 422", async () => {
    const w = httpWorld();
    const post = (apiKey: string | null, body: unknown) => {
      const r = request(w.http.app).post("/api/monitor/readings");
      if (apiKey) r.set("x-api-key", apiKey);
      return r.send(body as object);
    };
    assert.equal((await post(null, { parameter: "pulse", value: 80 })).status, 401);
    assert.equal((await post(key(serial(3)), { parameter: "pulse", value: 80 })).status, 409);
    w.admit(3);
    assert.equal((await post(key(serial(3)), { parameter: "pulse", value: 999 })).status, 422);
    assert.equal((await post(key(serial(3)), { readings: [] })).status, 422);
    const batch = await post(key(serial(3)), { readings: [{ parameter: "pulse", value: 80 }, { parameter: "pulse", value: 999 }] });
    assert.equal(batch.status, 200);
    assert.equal(batch.body.rejected.length, 1);
  });
});

describe("C2-F1 Ward dashboard and C1-F6 trend (HTTP)", () => {
  it("shows all beds with colour band and open alarms, highest priority first", async () => {
    const w = httpWorld();
    w.checkIn("u-lea");
    const a = w.admit(2);
    w.admit(5);
    w.send(2, SCORE_6);
    w.send(5);
    const lea = await w.login("lea");
    const res = await lea.get("/api/ward");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.tiles.map((t: { bed: number }) => t.bed), [2, 5]);
    assert.equal(res.body.tiles[0].score.band, "medium");
    assert.equal(res.body.tiles[1].score.band, "low");
    assert.equal(res.body.openAlarms.length, 1);
    assert.equal(res.body.freeBeds.length, 22);

    w.clock.advanceMinutes(60);
    w.send(2);
    const trend = await lea.get(`/api/admissions/${a.id}/trend?hours=6`);
    assert.equal(trend.status, 200);
    const totals = trend.body.news2.map((p: { total: number | null }) => p.total).filter((t: number | null) => t !== null);
    assert.deepEqual(totals, [6, 0], "6 at the first readings, 0 an hour later");
    assert.equal(trend.body.alarms.length, 1);
    assert.ok(trend.body.vitals.pulse.length >= 2);
  });

  it("logs a view of the dashboard for each patient shown, but not the automatic refresh (C4-F4)", async () => {
    const w = httpWorld();
    w.admit(1);
    w.admit(2);
    const lea = await w.login("lea");
    const before = w.services.accessLog.verify().entries;
    await lea.get("/api/ward");
    assert.equal(w.services.accessLog.verify().entries, before + 2);
    await lea.get("/api/ward").set("x-careflow-refresh", "1");
    assert.equal(w.services.accessLog.verify().entries, before + 2);
  });
});

describe("C2-F3 Acknowledge and C2-F5 close an alarm (HTTP)", () => {
  it("a nurse acknowledges, a doctor closes with a note", async () => {
    const w = httpWorld();
    w.checkIn("u-lea");
    const a = w.admit(4);
    w.send(4, SCORE_6);
    const alarmId = w.services.ctx.store.alarms.openFor(a.id)!.id;
    const weber = await w.login("weber");
    assert.equal((await weber.post(`/api/alarms/${alarmId}/acknowledge`)).status, 403);
    assert.equal((await weber.post(`/api/alarms/${alarmId}/close`).send({ note: "Seen." })).status, 409);
    const lea = await w.login("lea");
    assert.equal((await lea.post(`/api/alarms/${alarmId}/acknowledge`)).body.state, "acknowledged");
    assert.equal((await weber.post(`/api/alarms/${alarmId}/close`).send({ note: "" })).status, 422);
    const closed = await weber.post(`/api/alarms/${alarmId}/close`).send({ note: "Furosemide given, breathing better." });
    assert.equal(closed.body.state, "closed");
    assert.equal(closed.body.closedBy, "Dr. Jonas Weber");
  });
});

describe("C3-F4 Ward report (HTTP)", () => {
  it("the head nurse downloads the week as CSV", async () => {
    const w = httpWorld();
    const andrea = await w.login("andrea");
    const res = await andrea.get("/api/report.csv?week=2026-W50");
    assert.equal(res.status, 200);
    assert.match(String(res.headers["content-type"]), /text\/csv/);
    assert.match(String(res.headers["content-disposition"]), /careflow-ward-report-2026-W50\.csv/);
    assert.equal(res.text.trim().split(/\r?\n/).length, 9);
    assert.equal((await andrea.get("/api/report?week=nonsense")).status, 422);
  });
});

describe("C4-F3 Manage user accounts (HTTP)", () => {
  it("the administrator creates a user who can then sign in; deactivation blocks sign-in", async () => {
    const w = httpWorld();
    const thomas = await w.login("thomas");
    const created = await thomas.post("/api/users").send({ username: "marc", displayName: "Marc Dubois", role: "doctor", password: "initial-pass" });
    assert.equal(created.status, 200);
    assert.equal(created.body.passwordHash, undefined);
    const marc = await request(w.http.app).post("/api/auth/login").send({ username: "marc", password: "initial-pass" });
    assert.equal(marc.body.startPage, "/escalations");
    await thomas.patch(`/api/users/${created.body.id}`).send({ active: false });
    assert.equal((await request(w.http.app).post("/api/auth/login").send({ username: "marc", password: "initial-pass" })).status, 401);
    assert.equal((await thomas.patch("/api/users/u-thomas").send({ active: false })).status, 409);
  });

  it("a deactivated user's open session stops working", async () => {
    const w = httpWorld();
    const nadia = await w.login("nadia");
    const thomas = await w.login("thomas");
    await thomas.patch("/api/users/u-nadia").send({ active: false });
    assert.equal((await nadia.get("/api/ward")).status, 401);
  });
});

describe("C4-F4 Access log (HTTP)", () => {
  it("the administrator filters, verifies and exports the log; the export itself is logged", async () => {
    const w = httpWorld();
    const a = w.admit(1);
    const lea = await w.login("lea");
    await lea.get(`/api/admissions/${a.id}`);
    const thomas = await w.login("thomas");
    const patientId = w.services.admissions.patientOf(a.id);
    const list = await thomas.get(`/api/access-log?patientId=${patientId}`);
    assert.equal(list.body[0].what, "Patient record");
    assert.equal(list.body[0].userName, "Léa Fontaine");
    assert.equal((await thomas.get("/api/access-log?from=garbage")).status, 422);
    const csv = await thomas.get(`/api/access-log.csv?patientId=${patientId}`);
    assert.match(csv.text, /Patient record/);
    assert.equal((await thomas.get(`/api/access-log?patientId=${patientId}`)).body[0].action, "export");
    assert.equal((await thomas.get("/api/access-log/verify")).body.valid, true);
  });
});

describe("Error handling", () => {
  it("rejects invalid JSON with 400 and unknown API routes with 404", async () => {
    const w = httpWorld();
    const bad = await request(w.http.app).post("/api/auth/login").set("content-type", "application/json").send("{oops");
    assert.equal(bad.status, 400);
    assert.equal((await request(w.http.app).get("/api/nothing-here")).status, 404);
  });

  it("sets security headers", async () => {
    const w = httpWorld();
    const res = await request(w.http.app).get("/health");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.match(String(res.headers["content-security-policy"]), /default-src 'self'/);
    assert.equal(res.headers["x-powered-by"], undefined);
  });
});
