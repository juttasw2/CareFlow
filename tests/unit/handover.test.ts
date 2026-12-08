import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCORE_6, T0, world, type World } from "../helpers";

/** 01:00 to 06:30 of the night shift: 8 patients, 5 of them with an alarm. */
function night(): { w: World; ids: string[] } {
  const w = world(T0);
  w.checkIn("u-lea");
  w.checkIn("u-weber");
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map((bed) => w.admit(bed).id);
  for (let bed = 1; bed <= 8; bed++) w.send(bed);
  w.clock.advanceMinutes(30);
  for (let bed = 1; bed <= 5; bed++) w.send(bed, SCORE_6);
  for (let bed = 1; bed <= 5; bed++) {
    const a = w.services.ctx.store.alarms.openFor(ids[bed - 1])!;
    w.services.alarms.acknowledge(w.actor("u-lea"), a.id);
  }
  return { w, ids };
}

const at = (w: World, hhmm: string) => {
  // ward time on 7 Dec 2026 is UTC+1
  const [h, m] = hhmm.split(":").map(Number);
  w.clock.set(new Date(Date.UTC(2026, 11, 7, h - 1, m)));
};

describe("C3-F1 Generate handover summary", () => {
  it("is available 30 minutes before the end of the shift, not earlier", () => {
    const { w } = night();
    at(w, "06:29");
    w.services.tick();
    assert.equal(w.services.handover.get(w.actor("u-lea")).fromShift.name, "late", "06:29: still the handover into the night");
    at(w, "06:30");
    w.services.tick();
    const h = w.services.handover.get(w.actor("u-lea"));
    assert.equal(h.fromShift.name, "night");
    assert.equal(h.toShift.name, "early");
  });

  it("with 8 patients and 5 alarms it lists all 8 patients and all 5 alarms, highest score first", () => {
    const { w } = night();
    at(w, "06:30");
    for (let bed = 1; bed <= 8; bed++) w.send(bed, bed <= 5 ? SCORE_6 : {});
    w.services.tick();
    const h = w.services.handover.get(w.actor("u-lea"));
    assert.equal(h.items.length, 8);
    assert.equal(h.items.reduce((n, i) => n + i.alarms.length, 0), 5);
    assert.deepEqual(h.items.map((i) => i.currentScore?.total), [6, 6, 6, 6, 6, 0, 0, 0]);
    assert.equal(h.items[0].highestScore, 6);
    assert.equal(h.items[0].startScore, 0);
    assert.equal(h.items[0].trend, "rising");
    assert.equal(h.items[7].trend, "stable");
  });

  it("includes the notes and the changes of manual observations of the shift", () => {
    const { w, ids } = night();
    w.services.admissions.addNote(w.actor("u-lea"), ids[0], "Short of breath lying flat.");
    w.observe(ids[0], "alert", true);
    at(w, "06:30");
    w.services.tick();
    const item = w.services.handover.get(w.actor("u-lea")).items.find((i) => i.admissionId === ids[0])!;
    assert.equal(item.notes.length, 1);
    // newest first: oxygen started, then the observation recorded at admission
    assert.equal(item.observationChanges.length, 2);
    assert.equal(item.observationChanges[0].supplementalOxygen, true);
    assert.equal(item.observationChanges[1].supplementalOxygen, false);
  });
});

describe("C3-F2 Add handover remark", () => {
  it("the nurse of the outgoing shift adds a remark of at most 500 characters", () => {
    const { w } = night();
    at(w, "06:35");
    w.services.tick();
    const item = w.services.handover.get(w.actor("u-lea")).items[0];
    const dto = w.services.handover.remark(w.actor("u-lea"), item.id, "Check fluid balance in the morning round.");
    assert.equal(dto.remark, "Check fluid balance in the morning round.");
    assert.equal(dto.remarkBy, "Léa Fontaine");
    assert.throws(() => w.services.handover.remark(w.actor("u-lea"), item.id, "x".repeat(501)), /500/);
    assert.doesNotThrow(() => w.services.handover.remark(w.actor("u-lea"), item.id, "é".repeat(500)));
  });

  it("other nurses cannot add remarks", () => {
    const { w } = night();
    at(w, "06:35");
    w.services.tick();
    const item = w.services.handover.get(w.actor("u-lea")).items[0];
    assert.throws(() => w.services.handover.remark(w.actor("u-nadia"), item.id, "Hello"), /Only the nurse of the night shift/);
  });
});

describe("C3-F3 Confirm handover", () => {
  it("only a nurse checked in for the next shift confirms; the handover completes when every patient is confirmed", () => {
    const { w } = night();
    at(w, "06:40");
    w.services.tick();
    w.checkIn("u-nadia", "next");
    const h = w.services.handover.get(w.actor("u-nadia"));
    assert.equal(h.canConfirm, true);
    assert.throws(() => w.services.handover.confirm(w.actor("u-lea"), h.items[0].id), /Only a nurse checked in for the early shift/);
    at(w, "07:05");
    for (const i of h.items) {
      const dto = w.services.handover.confirm(w.actor("u-nadia"), i.id);
      assert.equal(dto.confirmedBy, "Nadia Rossier");
      assert.equal(dto.outgoingNurse, "Léa Fontaine");
    }
    const done = w.services.handover.get(w.actor("u-nadia"));
    assert.equal(done.status, "completed");
    assert.equal(done.confirmed, 8);
    assert.throws(() => w.services.handover.confirm(w.actor("u-nadia"), h.items[0].id), /already been taken over/);
  });

  it("items not confirmed 30 minutes after the shift start go to the head nurse's list", () => {
    const { w } = night();
    at(w, "06:40");
    w.services.tick();
    w.checkIn("u-nadia", "next");
    const items = w.services.handover.get(w.actor("u-nadia")).items;
    at(w, "07:10");
    for (const i of items.slice(0, 6)) w.services.handover.confirm(w.actor("u-nadia"), i.id);
    at(w, "07:29");
    w.services.tick();
    assert.equal(w.services.handover.overdue().length, 0);
    at(w, "07:30");
    w.services.tick();
    const overdue = w.services.handover.overdue();
    assert.equal(overdue.length, 2);
    assert.equal(overdue[0].outgoingNurse, "Léa Fontaine");
  });

  it("a patient discharged before the takeover needs no confirmation", () => {
    const { w, ids } = night();
    at(w, "06:40");
    w.services.tick();
    w.checkIn("u-nadia", "next");
    w.services.admissions.discharge(w.actor("u-lea"), ids[7]);
    const h = w.services.handover.get(w.actor("u-nadia"));
    assert.equal(h.total, 7);
  });
});
