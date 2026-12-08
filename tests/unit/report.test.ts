import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isoWeekOf, shiftWeek, weekRange } from "../../shared/time";
import { median } from "../../server/src/services/report";
import { SCORE_6, SCORE_7, T0, world } from "../helpers";

describe("C3-F4 Ward report", () => {
  it("median of acknowledgement times", () => {
    assert.equal(median([]), null);
    assert.equal(median([3]), 3);
    assert.equal(median([9, 3]), 6);
    assert.equal(median([1, 9, 3]), 3);
  });

  it("ISO weeks of the ward calendar", () => {
    assert.equal(isoWeekOf(T0), "2026-W50");
    assert.equal(isoWeekOf(new Date("2026-01-01T12:00:00Z")), "2026-W01");
    assert.equal(isoWeekOf(new Date("2027-01-01T12:00:00Z")), "2026-W53");
    assert.equal(shiftWeek("2026-W50", -1), "2026-W49");
    assert.equal(weekRange("2026-W50").days[0], "2026-12-07");
    assert.equal(weekRange("2026-W50").days.length, 7);
  });

  it("counts alarms by priority, time to acknowledge, escalations and handovers in time", () => {
    const w = world(T0);
    w.checkIn("u-lea");
    w.checkIn("u-weber");
    const a = w.admit(1);
    const b = w.admit(2);
    w.admit(3);
    w.send(1, SCORE_6);
    w.send(2, SCORE_6);
    w.send(3, SCORE_7); // high, escalated at once
    w.clock.advanceMinutes(3);
    w.services.alarms.acknowledge(w.actor("u-lea"), w.services.ctx.store.alarms.openFor(a.id)!.id);
    w.clock.advanceMinutes(6);
    w.services.alarms.acknowledge(w.actor("u-lea"), w.services.ctx.store.alarms.openFor(b.id)!.id);

    const r = w.services.report.week("2026-W50");
    assert.deepEqual(r.alarms, { total: 3, medium: 2, high: 1 });
    assert.equal(r.acknowledgement.count, 2);
    assert.equal(r.acknowledgement.medianMinutes, 6);
    assert.equal(r.acknowledgement.maxMinutes, 9);
    assert.equal(r.acknowledgement.within10, 2);
    assert.equal(r.escalations, 1);
    assert.equal(r.perDay[0].date, "2026-12-07");
    assert.equal(r.perDay[0].medium + r.perDay[0].high, 3);
  });

  it("an unconfirmed handover item counts only once its deadline has passed", () => {
    const w = world(T0);
    w.checkIn("u-lea");
    w.admit(1);
    w.admit(2);
    w.clock.set(new Date("2026-12-07T05:40:00Z")); // 06:40
    w.services.tick();
    w.checkIn("u-nadia", "next");
    const items = w.services.handover.get(w.actor("u-nadia")).items;
    w.clock.set(new Date("2026-12-07T06:10:00Z")); // 07:10
    w.services.handover.confirm(w.actor("u-nadia"), items[0].id);
    assert.deepEqual(w.services.report.week("2026-W50").handover, { items: 1, confirmedInTime: 1, share: 1 });
    w.clock.set(new Date("2026-12-07T06:31:00Z")); // 07:31
    assert.deepEqual(w.services.report.week("2026-W50").handover, { items: 2, confirmedInTime: 1, share: 0.5 });
  });

  it("CSV: one row per day and a week total, UTF-8 with BOM for Excel", () => {
    const w = world(T0);
    const csv = w.services.report.csv("2026-W50");
    assert.ok(csv.startsWith("﻿"));
    const lines = csv.trim().split(/\r?\n/);
    assert.equal(lines.length, 1 + 7 + 1);
    assert.match(lines[0], /Date,Alarms,Medium priority,High priority,Escalations/);
    assert.match(lines[8], /^Week 2026-W50,0,/);
  });

  it("rejects an invalid week", () => {
    const w = world(T0);
    assert.throws(() => w.services.report.week("last week"), /2026-W49/);
  });
});
