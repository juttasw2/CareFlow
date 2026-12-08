import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import request from "supertest";
import WebSocket from "ws";
import type { VitalParameter } from "../../shared/news2";
import { Db } from "../../server/src/data/db";
import { createApp } from "../../server/src/http/app";
import { PushHub } from "../../server/src/http/push";
import { BCRYPT_COST } from "../../server/src/services/auth";
import { key, NORMAL, PASSWORD, SCORE_6, serial, T0, world } from "../helpers";
import { httpWorld } from "./http";

const PARAMS = Object.keys(NORMAL) as VitalParameter[];
const batch = (vitals: Partial<Record<VitalParameter, number>>, at: Date) => {
  const all = { ...NORMAL, ...vitals };
  return { readings: PARAMS.map((p) => ({ parameter: p, value: all[p], measuredAt: at.toISOString() })) };
};

/** A real HTTP server with the push channel on a free port. */
async function liveServer(w = httpWorld()) {
  const server: Server = createServer(w.http.app);
  const push = new PushHub(server, w.http.sessionParser, w.services);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookieOf = async (username: string) => {
    const res = await request(base).post("/api/auth/login").send({ username, password: PASSWORD });
    return String(res.headers["set-cookie"]).split(";")[0];
  };
  const stop = async () => {
    push.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { w, base, cookieOf, stop };
}

const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)];

describe("C1-F3 24 monitors for 10 minutes", () => {
  it("accepts every reading of 24 monitors sending 5 parameters every 5 seconds", async () => {
    const w = httpWorld();
    for (let bed = 1; bed <= 24; bed++) w.admit(bed);
    const before = w.services.ctx.store.readings.count();
    for (let step = 0; step < 120; step++) {
      await Promise.all(Array.from({ length: 24 }, (_, i) =>
        request(w.http.app).post("/api/monitor/readings").set("x-api-key", key(serial(i + 1))).send(batch({ pulse: 70 + (step % 10) }, w.clock.now()))
          .expect(200)));
      w.clock.advanceSeconds(5);
      if (step % 12 === 0) w.services.tick();
    }
    assert.equal(w.services.ctx.store.readings.count() - before, 24 * 120 * 5);
    assert.equal(w.services.ctx.store.rejected.count(), 0);
    const ward = w.services.ward.dashboard();
    assert.ok(ward.tiles.every((t) => t.score?.status === "complete"), "every bed has a complete score");
  });
});

describe("C5-NF1 Protected passwords and connections", () => {
  it("stores every password as a bcrypt hash with cost ≥ 10", () => {
    const w = world();
    const users = w.services.ctx.store.users.all();
    assert.ok(users.length >= 6);
    for (const u of users) {
      const m = /^\$2[aby]\$(\d{2})\$/.exec(u.passwordHash);
      assert.ok(m, `${u.username} has a bcrypt hash`);
      assert.ok(Number(m[1]) >= 10);
    }
    assert.ok(BCRYPT_COST >= 10);
  });

  it("refuses or redirects plain HTTP when HTTPS is required", async () => {
    const w = world();
    const app = createApp({ services: w.services, sessionSecret: "s", clientDir: null, requireHttps: true, secureCookies: true }).app;
    const get = await request(app).get("/ward");
    assert.equal(get.status, 308);
    assert.match(String(get.headers.location), /^https:\/\//);
    assert.equal((await request(app).post("/api/auth/login").send({ username: "lea", password: PASSWORD })).status, 403);
    const viaProxy = await request(app).post("/api/auth/login").set("x-forwarded-proto", "https").send({ username: "lea", password: PASSWORD });
    assert.equal(viaProxy.status, 200);
    assert.match(String(viaProxy.headers["set-cookie"]), /Secure/);
    assert.match(String(viaProxy.headers["strict-transport-security"]), /max-age/);
  });

  it("writes no passwords and no vital sign values to the server log", async () => {
    const lines: string[] = [];
    const original = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const k of Object.keys(original) as (keyof typeof original)[]) console[k] = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
    try {
      const w = httpWorld();
      w.admit(3);
      await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: "Secret-Wrong-123" });
      await request(w.http.app).post("/api/auth/login").send({ username: "lea", password: PASSWORD });
      await request(w.http.app).post("/api/monitor/readings").set("x-api-key", key(serial(3))).send(batch({ pulse: 137 }, w.clock.now()));
      await request(w.http.app).post("/api/monitor/readings").set("x-api-key", "leaked-key-xyz").send(batch({ pulse: 139 }, w.clock.now()));
      await request(w.http.app).post("/api/monitor/readings").set("x-api-key", key(serial(3))).send({ parameter: "pulse", value: 444 });
    } finally {
      Object.assign(console, original);
    }
    const log = lines.join("\n");
    for (const secret of ["Secret-Wrong-123", PASSWORD, "leaked-key-xyz", "137", "139", "444"]) assert.ok(!log.includes(secret), `log contains ${secret}`);
  });
});

describe("C5-NF2 Complete access logging", () => {
  it("100 views and changes by all four roles produce 100 log entries", async () => {
    const w = httpWorld();
    w.checkIn("u-lea");
    const a = w.admit(1);
    const patientId = w.services.admissions.patientOf(a.id);
    const agents = { lea: await w.login("lea"), weber: await w.login("weber"), andrea: await w.login("andrea"), thomas: await w.login("thomas") };
    const start = w.services.accessLog.verify().entries;
    const actions = [
      () => agents.lea.get(`/api/admissions/${a.id}`),
      () => agents.weber.get(`/api/admissions/${a.id}/trend?hours=6`),
      () => agents.andrea.post(`/api/admissions/${a.id}/notes`).send({ text: "Checked." }),
      () => agents.thomas.get(`/api/access-log.csv?patientId=${patientId}`),
    ];
    for (let i = 0; i < 100; i++) assert.equal((await actions[i % 4]()).status, 200);
    const entries = w.services.accessLog.query({ limit: 1000 }).filter((e) => e.seq > start);
    assert.equal(entries.length, 100);
    const byRole = new Map<string, number>();
    for (const e of entries) byRole.set(e.role, (byRole.get(e.role) ?? 0) + 1);
    assert.deepEqual(Object.fromEntries(byRole), { admin: 25, head_nurse: 25, doctor: 25, nurse: 25 });
    assert.equal(w.services.accessLog.verify().valid, true);
  });

  it("no API endpoint edits or deletes a log entry", () => {
    const w = httpWorld();
    const logRoutes = w.http.routes.filter((r) => r.path.startsWith("/access-log"));
    assert.ok(logRoutes.length >= 3);
    assert.deepEqual(logRoutes.filter((r) => r.method !== "get"), []);
  });
});

describe("C5-NF3 Data minimisation and local hosting", () => {
  it("the patient table holds only the fields of the domain model", () => {
    const w = world();
    assert.deepEqual(w.db.columns("patient").sort(), ["date_of_birth", "family_name", "given_name", "id", "patient_number", "pregnant"]);
  });

  it("makes no calls to external services", async () => {
    const connections: string[] = [];
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
      // Node passes either (port, host), (options) or an internal [options, callback] array.
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof first === "object" && first ? (first as { host?: string; path?: string }).host ?? (first as { path?: string }).path : args[1];
      connections.push(String(host ?? "localhost"));
      return (connect as (...a: unknown[]) => net.Socket).apply(this, args);
    } as typeof connect;
    const live = await liveServer();
    try {
      const { w, base } = live;
      w.checkIn("u-lea");
      const a = w.admit(2);
      const lea = request.agent(base);
      await lea.post("/api/auth/login").send({ username: "lea", password: PASSWORD });
      await request(base).post("/api/monitor/readings").set("x-api-key", key(serial(2))).send(batch(SCORE_6, w.clock.now()));
      await lea.get("/api/ward");
      await lea.get(`/api/admissions/${a.id}/trend`);
      w.clock.set(new Date(T0.getTime() + 5.5 * 3600_000));
      w.services.tick();
      await lea.get("/api/handover");
    } finally {
      await live.stop();
      net.Socket.prototype.connect = connect;
    }
    const external = connections.filter((h) => !["127.0.0.1", "localhost", "::1"].includes(h));
    assert.deepEqual(external, []);
    assert.ok(connections.length > 0, "the check saw the test's own local connections");
  });

  it("the web app may only connect to its own server", async () => {
    const w = world();
    const res = await request(createApp({ services: w.services, sessionSecret: "s", clientDir: null }).app).get("/health");
    const csp = String(res.headers["content-security-policy"]);
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /font-src 'self'/);
    assert.doesNotMatch(csp, /https?:\/\//);
  });
});

describe("C6-NF1 Alarm latency", () => {
  it("50 threshold violations from 24 monitors: 95% of alarms appear within 10 s, none after 20 s", async () => {
    const live = await liveServer();
    const { w, base, cookieOf } = live;
    try {
      w.checkIn("u-lea");
      const ids = Array.from({ length: 24 }, (_, i) => w.admit(i + 1).id);
      for (let bed = 1; bed <= 24; bed++) w.send(bed);
      const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie: await cookieOf("lea") } });
      const waiting = new Map<number, (t: number) => void>();
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "alarm" && msg.event === "raised") waiting.get(msg.bed)?.(performance.now());
      });
      await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });

      const latencies: number[] = [];
      for (let i = 0; i < 50; i++) {
        const bed = (i % 24) + 1;
        w.clock.advanceSeconds(5);
        // Background load: the other monitors keep sending normal values.
        const others = [1, 2, 3].map((k) => ((bed + k * 7) % 24) + 1).filter((b) => b !== bed);
        const seen = new Promise<number>((resolve) => waiting.set(bed, resolve));
        const t0 = performance.now();
        await Promise.all([
          request(base).post("/api/monitor/readings").set("x-api-key", key(serial(bed))).send(batch(SCORE_6, w.clock.now())).expect(200),
          ...others.map((b) => request(base).post("/api/monitor/readings").set("x-api-key", key(serial(b))).send(batch({}, w.clock.now()))),
        ]);
        const t1 = await Promise.race([seen, new Promise<number>((r) => setTimeout(() => r(t0 + 20_001), 20_000))]);
        latencies.push(t1 - t0);
        waiting.delete(bed);
        // The nurse handles the alarm and the patient recovers, so the next violation raises a new one.
        const alarm = w.services.ctx.store.alarms.openFor(ids[bed - 1])!;
        w.services.alarms.acknowledge(w.actor("u-lea"), alarm.id);
        w.services.alarms.close(w.actor("u-lea"), alarm.id, "Repositioned, values back to normal.");
        w.send(bed);
      }
      ws.close();
      const p95 = percentile(latencies, 95);
      const max = Math.max(...latencies);
      console.log(`  alarm latency: median ${percentile(latencies, 50).toFixed(0)} ms, p95 ${p95.toFixed(0)} ms, max ${max.toFixed(0)} ms`);
      assert.equal(latencies.length, 50);
      assert.ok(p95 <= 10_000, `p95 ${p95} ms`);
      assert.ok(max <= 20_000, `max ${max} ms`);
    } finally {
      await live.stop();
    }
  });
});

describe("C6-NF2 Response time under load", () => {
  it("dashboard, 24-hour trend and handover load within 2 s in 19 of 20 tests (24 beds, 24 h of 5-second data, monitors sending)", async () => {
    const start = new Date(T0.getTime() + 5.5 * 3600_000); // 06:30, handover is open
    const live = await liveServer(httpWorld(start));
    const { w, base, cookieOf } = live;
    try {
      w.checkIn("u-lea");
      const ids = Array.from({ length: 24 }, (_, i) => w.admit(i + 1).id);
      // 24 hours of history: 5 parameters every 5 seconds for 24 beds (about 2 million readings).
      const from = start.getTime() - 24 * 3600_000;
      w.db.tx(() => {
        for (let b = 0; b < 24; b++) {
          const monitorId = w.monitorId(b + 1);
          for (let t = from; t < start.getTime(); t += 5000) {
            const at = new Date(t).toISOString();
            for (const p of PARAMS) {
              w.db.run("INSERT INTO vital_sign_reading (admission_id, monitor_id, parameter, value, measured_at, received_at) VALUES (?, ?, ?, ?, ?, ?)",
                ids[b], monitorId, p, NORMAL[p] + ((t / 5000) % 3), at, at);
            }
          }
        }
      });
      for (let bed = 1; bed <= 24; bed++) w.send(bed, bed % 4 === 0 ? SCORE_6 : {});
      w.services.tick();
      const cookie = await cookieOf("lea");

      let sending = true;
      let rejectedUnderLoad = 0;
      const load = (async () => {
        while (sending) {
          await Promise.all(Array.from({ length: 24 }, (_, i) =>
            request(base).post("/api/monitor/readings").set("x-api-key", key(serial(i + 1))).send(batch({}, w.clock.now()))
              .then((r) => { if (r.status !== 200) rejectedUnderLoad++; })));
          await new Promise((r) => setTimeout(r, 250));
        }
      })();

      const times: Record<string, number[]> = { dashboard: [], trend: [], handover: [] };
      for (let i = 0; i < 20; i++) {
        for (const [name, url] of [["dashboard", "/api/ward"], ["trend", `/api/admissions/${ids[i]}/trend?hours=24`], ["handover", "/api/handover"]] as const) {
          const t0 = performance.now();
          const res = await request(base).get(url).set("cookie", cookie);
          times[name].push(performance.now() - t0);
          assert.equal(res.status, 200, name);
        }
      }
      sending = false;
      await load;
      for (const [name, xs] of Object.entries(times)) {
        const fast = xs.filter((x) => x <= 2000).length;
        console.log(`  ${name}: median ${percentile(xs, 50).toFixed(0)} ms, max ${Math.max(...xs).toFixed(0)} ms, ${fast}/20 within 2 s`);
        assert.ok(fast >= 19, `${name}: ${fast}/20 within 2 s`);
      }
      assert.equal(rejectedUnderLoad, 0);
    } finally {
      await live.stop();
    }
  });
});

describe("C6-NF3 Availability and no data loss", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "careflow-nfr-"));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps all readings, alarms and handover items after a restart and answers again at once", async () => {
    const file = path.join(dir, "careflow.db");
    const first = world(T0, new Db(file));
    first.checkIn("u-lea");
    for (let bed = 1; bed <= 4; bed++) first.admit(bed);
    for (let bed = 1; bed <= 4; bed++) first.send(bed, bed <= 2 ? SCORE_6 : {});
    first.clock.set(new Date(T0.getTime() + 5.5 * 3600_000));
    first.services.tick();
    const before = {
      readings: first.services.ctx.store.readings.count(),
      alarms: first.services.alarms.list("shift", first.actor("u-lea")).length,
      handover: first.services.handover.get(first.actor("u-lea")).items.length,
      log: first.services.accessLog.verify().entries,
    };
    assert.deepEqual([before.alarms, before.handover], [2, 4]);
    first.db.close();

    const t0 = performance.now();
    const second = world(new Date(T0.getTime() + 5.5 * 3600_000), new Db(file));
    const app = createApp({ services: second.services, sessionSecret: "s", clientDir: null }).app;
    assert.equal((await request(app).get("/health")).status, 200);
    const startup = performance.now() - t0;
    assert.ok(startup < 60_000, `answers after ${startup} ms`);
    assert.deepEqual({
      readings: second.services.ctx.store.readings.count(),
      alarms: second.services.alarms.list("shift", second.actor("u-lea")).length,
      handover: second.services.handover.get(second.actor("u-lea")).items.length,
      log: second.services.accessLog.verify().entries,
    }, before);
    assert.equal(second.services.accessLog.verify().valid, true);
    assert.equal(second.services.auth.signIn("lea", PASSWORD).id, "u-lea");
    second.db.close();
  });
});
