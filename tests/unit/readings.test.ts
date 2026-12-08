import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { key, serial, world } from "../helpers";

const reading = (parameter: string, value: unknown, measuredAt?: string) => ({ parameter, value, measuredAt });

describe("C1-F3 Receive vital signs", () => {
  it("stores valid readings with the admission the monitor is assigned to", () => {
    const w = world();
    const a = w.admit(7);
    const r = w.services.scoring.ingest(key(serial(7)), [reading("pulse", 112), reading("respirationRate", 23)]);
    assert.deepEqual(r, { accepted: 2, rejected: [] });
    assert.equal(w.services.ctx.store.readings.latest(a.id, "pulse", w.clock.now().toISOString())?.value, 112);
  });

  it("rejects an invalid API key and logs it", () => {
    const w = world();
    w.admit(7);
    assert.throws(() => w.services.scoring.ingest("wrong-key", [reading("pulse", 80)]), (e: Error & { status?: number }) => e.status === 401);
    assert.throws(() => w.services.scoring.ingest(undefined, [reading("pulse", 80)]), (e: Error & { status?: number }) => e.status === 401);
    const rejected = w.services.monitors.rejected(10);
    assert.equal(rejected.length, 2);
    assert.equal(rejected[0].reason, "Invalid API key");
  });

  it("deactivated monitor: readings are rejected and logged", () => {
    const w = world();
    w.services.monitors.setActive(w.monitorId(19), false);
    assert.throws(() => w.services.scoring.ingest(key(serial(19)), [reading("pulse", 80)]), (e: Error & { status?: number }) => e.status === 403);
    assert.equal(w.services.monitors.rejected(10)[0].reason, "Monitor deactivated");
  });

  it("a monitor cannot be deactivated while it is assigned to a bed", () => {
    const w = world();
    w.admit(7);
    assert.throws(() => w.services.monitors.setActive(w.monitorId(7), false), /assigned/);
  });

  it("rejects readings of a monitor without assignment", () => {
    const w = world();
    assert.throws(() => w.services.scoring.ingest(key(serial(20)), [reading("pulse", 80)]), (e: Error & { status?: number }) => e.status === 409);
  });

  it("rejects improbable values and keeps the valid readings of the same request", () => {
    const w = world();
    w.admit(7);
    const r = w.services.scoring.ingest(key(serial(7)), [
      reading("pulse", 80), reading("pulse", 400), reading("oxygenSaturation", 101), reading("temperature", 29.9),
      reading("bloodSugar", 5), reading("pulse", "fast"), reading("respirationRate", 16),
    ]);
    assert.equal(r.accepted, 2);
    assert.deepEqual(r.rejected.map((x) => x.index), [1, 2, 3, 4, 5]);
    assert.match(r.rejected[0].reason, /Pulse 400 is improbable/);
    assert.match(r.rejected[3].reason, /Unknown parameter/);
  });

  it("rejects a request where every reading is invalid with 422", () => {
    const w = world();
    w.admit(7);
    assert.throws(() => w.services.scoring.ingest(key(serial(7)), [reading("pulse", -5)]), (e: Error & { status?: number }) => e.status === 422);
  });

  it("rejects measurement times in the future and accepts slight clock drift", () => {
    const w = world();
    w.admit(7);
    const now = w.clock.now().getTime();
    const r = w.services.scoring.ingest(key(serial(7)), [
      reading("pulse", 80, new Date(now + 30_000).toISOString()),
      reading("pulse", 80, new Date(now + 5 * 60_000).toISOString()),
      reading("pulse", 80, "yesterday"),
    ]);
    assert.equal(r.accepted, 1);
    assert.match(r.rejected[0].reason, /future/);
    assert.match(r.rejected[1].reason, /ISO 8601/);
  });

  it("the boundaries of the plausible ranges are accepted", () => {
    const w = world();
    w.admit(7);
    const r = w.services.scoring.ingest(key(serial(7)), [
      reading("respirationRate", 0), reading("respirationRate", 80), reading("oxygenSaturation", 50), reading("oxygenSaturation", 100),
      reading("systolicBP", 40), reading("systolicBP", 300), reading("pulse", 20), reading("pulse", 250),
      reading("temperature", 30), reading("temperature", 45),
    ]);
    assert.equal(r.accepted, 10);
  });
});
