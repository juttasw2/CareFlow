import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import type { DemoDto, WardDto } from "../../shared/types";
import { Db } from "../../server/src/data/db";
import { DemoService } from "../../server/src/demo/demo-service";
import { createApp, type CareFlowApp } from "../../server/src/http/app";
import { PERSONA_HEADER } from "../../server/src/http/session";
import { createServices } from "../../server/src/services";
import { SystemClock } from "../../server/src/services/context";
import { httpWorld } from "./http";

/**
 * Presentation mode (demo only): the story clock stands still on a step, and each device frame
 * acts as one persona. Outside demo mode none of this is reachable.
 */
describe("presentation mode", () => {
  let real = Date.parse("2026-12-07T12:00:00Z");
  let clientDir: string;
  let http: CareFlowApp;
  let clock: SystemClock;

  before(() => {
    clientDir = mkdtempSync(path.join(tmpdir(), "careflow-client-"));
    writeFileSync(path.join(clientDir, "index.html"), "<!doctype html><title>CareFlow</title>");
    clock = new SystemClock(() => real);
    const services = createServices(new Db(":memory:"), clock);
    const demo = new DemoService(services, clock, () => {});
    demo.load("S2");
    http = createApp({ services, demo, sessionSecret: "test-secret", clientDir, realNow: () => real });
  });

  after(() => rmSync(clientDir, { recursive: true, force: true }));

  const as = (username: string) => ({ [PERSONA_HEADER]: username });
  const paul = (ward: WardDto) => ward.tiles.find((t) => t.patient.familyName === "Rochat")!;

  it("goto replays the night to a story minute and stops the clock there", async () => {
    const res = await request(http.app).post("/api/demo/goto").send({ minute: 161, scene: "S2" });
    assert.equal(res.status, 200);
    const demo = res.body as DemoDto;
    assert.deepEqual({ minute: demo.minute, running: demo.running, scene: demo.scene }, { minute: 161, running: false, scene: "S2" });
    const at = clock.now().getTime();
    real += 30 * 60_000;
    assert.equal(clock.now().getTime(), at);

    const ward = await request(http.app).get("/api/ward").set(as("lea.fontaine"));
    assert.equal(ward.status, 200);
    assert.equal(paul(ward.body).score?.total, 6); // S2: 02:40, NEWS2 from 2 to 6
    assert.equal(paul(ward.body).alarm?.state, "raised");
  });

  it("rejects a story minute outside the story", async () => {
    const res = await request(http.app).post("/api/demo/goto").send({ minute: 99_999 });
    assert.equal(res.status, 422);
  });

  it("a frame acts as an active persona, with that persona's role", async () => {
    const lea = await request(http.app).get("/api/auth/session").set(as("lea.fontaine"));
    assert.equal(lea.status, 200);
    assert.equal(lea.body.user.username, "lea.fontaine");
    // C4-F2 still applies: the administrator does not see the ward.
    assert.equal((await request(http.app).get("/api/ward").set(as("thomas.brunner"))).status, 403);
    // Deactivated and unknown accounts are no persona.
    assert.equal((await request(http.app).get("/api/ward").set(as("ines.moser"))).status, 401);
    assert.equal((await request(http.app).get("/api/ward").set(as("nobody"))).status, 401);
  });

  it("frames are not locked by the idle timeout", async () => {
    real += 3 * 60 * 60_000;
    assert.equal((await request(http.app).get("/api/ward").set(as("lea.fontaine"))).status, 200);
  });

  it("pages may be framed by the app itself and are never cached", async () => {
    const page = await request(http.app).get("/ward");
    assert.equal(page.headers["x-frame-options"], "SAMEORIGIN");
    assert.match(page.headers["content-security-policy"], /frame-ancestors 'self'/);
    assert.equal(page.headers["cache-control"], "no-store");
  });
});

describe("without demo mode", () => {
  it("ignores the persona header and keeps framing forbidden", async () => {
    const w = httpWorld();
    assert.equal((await request(w.http.app).get("/api/ward").set(PERSONA_HEADER, "lea")).status, 401);
    assert.equal((await request(w.http.app).post("/api/demo/goto").send({ minute: 0 })).status, 404);
    const res = await request(w.http.app).get("/api/auth/session");
    assert.equal(res.headers["x-frame-options"], "DENY");
  });
});
