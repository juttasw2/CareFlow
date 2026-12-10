import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RED_SCORE, SCORE_6, SCORE_7, world } from "../helpers";

const open = (w: ReturnType<typeof world>, admissionId: string) => w.services.ctx.store.alarms.openFor(admissionId);
const all = (w: ReturnType<typeof world>, admissionId: string) => w.services.ctx.store.alarms.forAdmission(admissionId);

describe("C2-F2 Raise alarm", () => {
  it("raises a medium alarm at NEWS2 5 or more and not below", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, { respirationRate: 21, temperature: 38.5, pulse: 95 }); // 4
    assert.equal(open(w, a.id), undefined);
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    const alarm = open(w, a.id);
    assert.ok(alarm);
    assert.equal(alarm.priority, "medium");
    assert.equal(alarm.state, "raised");
    assert.equal(alarm.triggerTotal, 6);
  });

  it("raises an alarm for a red score although the total is below 5", () => {
    const w = world();
    const a = w.admit(12);
    w.send(12, RED_SCORE);
    const alarm = open(w, a.id);
    assert.ok(alarm);
    assert.equal(alarm.triggerTotal, 3);
    assert.equal(alarm.triggerRedScore, true);
  });

  it("raises a high priority alarm at 7 or more, escalated at once", () => {
    const w = world();
    w.checkIn("u-weber");
    const a = w.admit(3);
    w.send(3, SCORE_7);
    const alarm = open(w, a.id)!;
    assert.equal(alarm.priority, "high");
    assert.equal(alarm.state, "escalated");
    assert.equal(alarm.escalatedTo, "u-weber");
    assert.equal(alarm.escalatedAt, alarm.raisedAt);
  });

  it("keeps one open alarm per admission while readings keep coming", () => {
    const w = world();
    const a = w.admit(7);
    for (let i = 0; i < 12; i++) {
      w.send(7, SCORE_6);
      w.clock.advanceSeconds(5);
    }
    assert.equal(all(w, a.id).length, 1);
  });

  it("raises the priority of the open alarm when the score reaches 7 and escalates it", () => {
    const w = world();
    w.checkIn("u-weber");
    const a = w.admit(3);
    w.send(3, SCORE_6);
    w.clock.advanceMinutes(3);
    w.send(3, SCORE_7);
    const alarms = all(w, a.id);
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].priority, "high");
    assert.ok(alarms[0].priorityRaisedAt);
    assert.equal(alarms[0].state, "escalated");
  });

  it("raises no alarm for an incomplete score", () => {
    const w = world();
    const a = w.admit(14);
    w.services.scoring.ingest("test-key-MON-14", [{ parameter: "pulse", value: 140, measuredAt: w.clock.now().toISOString() }]);
    assert.equal(open(w, a.id), undefined);
  });

  it("oxygen recalculates: starting oxygen adds 2 points and can raise an alarm (C1-F4)", () => {
    const w = world();
    const a = w.admit(3);
    w.send(3, { respirationRate: 21, oxygenSaturation: 95 }); // 3
    assert.equal(open(w, a.id), undefined);
    w.observe(a.id, "alert", true); // + 2 = 5
    const s = w.services.ctx.store.scores.latest(a.id)!;
    assert.equal(s.total, 5);
    assert.ok(open(w, a.id));
  });
});

describe("C2-F3 Acknowledge alarm", () => {
  it("stores who acknowledged and when, and stops the escalation", () => {
    const w = world();
    w.checkIn("u-weber");
    const a = w.admit(7);
    w.send(7, SCORE_6);
    w.clock.advanceMinutes(4);
    const alarm = open(w, a.id)!;
    const dto = w.services.alarms.acknowledge(w.actor("u-lea"), alarm.id);
    assert.equal(dto.state, "acknowledged");
    assert.equal(dto.acknowledgedBy, "Léa Fontaine");
    w.clock.advanceMinutes(20);
    w.services.tick();
    assert.equal(open(w, a.id)!.state, "acknowledged");
    assert.equal(open(w, a.id)!.escalatedAt, null);
  });

  it("an escalated alarm can still be acknowledged and stays escalated", () => {
    const w = world();
    w.checkIn("u-weber");
    const a = w.admit(7);
    w.send(7, SCORE_6);
    w.clock.advanceMinutes(10);
    w.services.tick();
    const dto = w.services.alarms.acknowledge(w.actor("u-lea"), open(w, a.id)!.id);
    assert.equal(dto.state, "escalated");
    assert.ok(dto.acknowledgedAt);
  });
});

describe("C2-F4 Escalate to doctor", () => {
  it("escalates a medium alarm after 10 minutes without acknowledgement, not before", () => {
    const w = world();
    w.checkIn("u-weber");
    const a = w.admit(7);
    w.send(7, SCORE_6);
    w.clock.advanceSeconds(9 * 60 + 59);
    w.services.tick();
    assert.equal(open(w, a.id)!.state, "raised");
    w.clock.advanceSeconds(1);
    w.services.tick();
    const alarm = open(w, a.id)!;
    assert.equal(alarm.state, "escalated");
    assert.equal(alarm.escalatedTo, "u-weber");
  });

  it("goes to the doctor who checked in last for the shift", () => {
    const w = world();
    w.checkIn("u-keller");
    w.clock.advanceMinutes(1);
    w.checkIn("u-weber");
    const a = w.admit(7);
    w.send(7, SCORE_7);
    assert.equal(open(w, a.id)!.escalatedTo, "u-weber");
  });

  it("without a doctor checked in, the escalation waits and is routed to the next doctor who checks in", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_7);
    assert.equal(open(w, a.id)!.state, "escalated");
    assert.equal(open(w, a.id)!.escalatedTo, null);
    w.checkIn("u-keller");
    assert.equal(open(w, a.id)!.escalatedTo, "u-keller");
  });

  it("publishes an alarm event for the push channel when escalating", () => {
    const w = world();
    w.checkIn("u-weber");
    const events: string[] = [];
    w.services.ctx.events.on("alarm", (e) => events.push(e.kind));
    w.admit(7);
    w.send(7, SCORE_6);
    w.clock.advanceMinutes(10);
    w.services.tick();
    assert.deepEqual(events, ["raised", "escalated"]);
  });
});

describe("C2-F5 Close alarm with note", () => {
  it("requires a note", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    const id = open(w, a.id)!.id;
    w.services.alarms.acknowledge(w.actor("u-lea"), id);
    assert.throws(() => w.services.alarms.close(w.actor("u-lea"), id, "   "), /note is required/);
    const dto = w.services.alarms.close(w.actor("u-lea"), id, "Oxygen started, doctor informed.");
    assert.equal(dto.state, "closed");
    assert.equal(dto.closingNote, "Oxygen started, doctor informed.");
  });

  it("cannot close an alarm nobody has acknowledged yet", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    assert.throws(() => w.services.alarms.close(w.actor("u-lea"), open(w, a.id)!.id, "note"), /Acknowledge/);
  });

  it("after closing above the threshold, a new alarm comes only at a higher level or after the score fell below 5", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    const first = open(w, a.id)!.id;
    w.services.alarms.acknowledge(w.actor("u-lea"), first);
    w.services.alarms.close(w.actor("u-lea"), first, "Reviewed, plan in place.");
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    assert.equal(open(w, a.id), undefined, "same level: no new alarm");
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_7);
    assert.equal(open(w, a.id)?.priority, "high", "higher level: new alarm");
  });

  it("an alarm nobody acknowledged stops by itself when the score falls below the threshold", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    const id = open(w, a.id)!.id;
    w.clock.advanceSeconds(5);
    w.send(7, {}); // 0
    assert.equal(open(w, a.id), undefined);
    const closed = all(w, a.id).find((x) => x.id === id)!;
    assert.equal(closed.state, "closed");
    assert.equal(closed.closedBy, null);
    assert.match(closed.closingNote ?? "", /below the alarm threshold/);
    // A second deterioration raises a new alarm.
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    assert.ok(open(w, a.id));
    assert.notEqual(open(w, a.id)!.id, id);
  });

  it("an acknowledged alarm stays open below the threshold and alerts again when the score rises again", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    const id = open(w, a.id)!.id;
    w.services.alarms.acknowledge(w.actor("u-lea"), id);
    const events: string[] = [];
    w.services.ctx.events.on("alarm", (e) => events.push(e.kind));
    w.clock.advanceSeconds(5);
    w.send(7, {}); // 0
    assert.equal(open(w, a.id)?.id, id, "a nurse is on it: she closes it with a note");
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    assert.deepEqual(events, ["recurred"]);
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    assert.deepEqual(events, ["recurred"], "no repeat while the score stays above the threshold");
  });

  it("a score below the threshold re-arms the alarm", () => {
    const w = world();
    const a = w.admit(7);
    w.send(7, SCORE_6);
    const id = open(w, a.id)!.id;
    w.services.alarms.acknowledge(w.actor("u-lea"), id);
    w.services.alarms.close(w.actor("u-lea"), id, "Reviewed.");
    w.clock.advanceSeconds(5);
    w.send(7, {}); // 0
    w.clock.advanceSeconds(5);
    w.send(7, SCORE_6);
    assert.ok(open(w, a.id));
    assert.equal(all(w, a.id).length, 2);
  });
});
