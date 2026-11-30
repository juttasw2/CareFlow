import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DomainError } from "../../server/src/model/domain";
import { createTestEnv, user } from "../helpers";

function expectDomainError(fn: () => unknown, status: number, pattern?: RegExp) {
  assert.throws(fn, (e: unknown) => e instanceof DomainError && e.status === status && (!pattern || pattern.test(e.message)));
}

describe("C1-F2 Search available slots", () => {
  it("returns only future, free slots of the requested department, ordered by time", () => {
    const env = createTestEnv();
    const slots = env.services.scheduling.searchSlots({ departmentId: "dep-cardio" });
    assert.ok(slots.length > 50);
    assert.ok(slots.every((s) => s.departmentId === "dep-cardio" && s.start > env.clock.now().toISOString()));
    assert.ok(!slots.some((s) => s.id === "slot-4"), "slot booked by Anna is excluded");
    assert.deepEqual(slots.map((s) => s.start), [...slots.map((s) => s.start)].sort());
  });

  it("returns nothing for another department without slots", () => {
    const env = createTestEnv();
    assert.equal(env.services.scheduling.searchSlots({ departmentId: "dep-psych" }).length, 0);
  });
});

describe("C1-F3 Book appointment", () => {
  it("books a free slot for the logged-in patient and sends a confirmation", () => {
    const env = createTestEnv();
    const anna = user(env, "anna.keller");
    const a = env.services.scheduling.book(anna, { slotId: "slot-1", type: "follow-up" });
    assert.equal(a.patientId, "p-anna");
    assert.equal(a.status, "booked");
    const notes = env.services.notifications.listFor(anna.id);
    assert.ok(notes.some((n) => n.title === "Appointment confirmed"));
  });

  it("rejects a second booking of the same slot with 409 and three alternatives", () => {
    const env = createTestEnv();
    env.services.scheduling.book(user(env, "anna.keller"), { slotId: "slot-2", type: "follow-up" });
    try {
      env.services.scheduling.book(user(env, "marco.bianchi"), { slotId: "slot-2", patientId: "p-peter", type: "consultation" });
      assert.fail("expected conflict");
    } catch (e) {
      assert.ok(e instanceof DomainError && e.status === 409);
      const alternatives = (e.details as { alternatives: unknown[] }).alternatives;
      assert.equal(alternatives.length, 3);
    }
  });

  it("limits a patient to three open bookings per department", () => {
    const env = createTestEnv();
    const anna = user(env, "anna.keller"); // already holds 1 appointment
    env.services.scheduling.book(anna, { slotId: "slot-1", type: "follow-up" });
    env.services.scheduling.book(anna, { slotId: "slot-2", type: "follow-up" });
    expectDomainError(() => env.services.scheduling.book(anna, { slotId: "slot-3", type: "follow-up" }), 422, /at most 3/);
  });

  it("allows urgent appointments only for staff", () => {
    const env = createTestEnv();
    expectDomainError(() => env.services.scheduling.book(user(env, "anna.keller"), { slotId: "slot-1", type: "urgent" }), 403);
    const a = env.services.scheduling.book(user(env, "marco.bianchi"), { slotId: "slot-1", patientId: "p-anna", type: "urgent" });
    assert.equal(a.type, "urgent");
  });

  it("rejects past slots", () => {
    const env = createTestEnv();
    env.clock.advanceHours(24 * 30);
    expectDomainError(() => env.services.scheduling.book(user(env, "anna.keller"), { slotId: "slot-1", type: "follow-up" }), 422, /past/);
  });
});

describe("C1-F4 Reschedule or cancel", () => {
  it("lets a patient cancel more than 24 h before the start", () => {
    const env = createTestEnv();
    const c = env.services.scheduling.cancel(user(env, "anna.keller"), "appt-1");
    assert.equal(c.status, "cancelled");
  });

  it("blocks patient cancellation within 24 h but allows staff", () => {
    const env = createTestEnv();
    env.clock.advanceHours(3);
    expectDomainError(() => env.services.scheduling.cancel(user(env, "anna.keller"), "appt-1"), 422, /24 hours/);
    assert.equal(env.services.scheduling.cancel(user(env, "marco.bianchi"), "appt-1").status, "cancelled");
  });

  it("reschedules atomically: a failed move keeps the old appointment", () => {
    const env = createTestEnv();
    const anna = user(env, "anna.keller");
    env.services.scheduling.book(user(env, "marco.bianchi"), { slotId: "slot-9", patientId: "p-peter", type: "consultation" });
    expectDomainError(() => env.services.scheduling.reschedule(anna, "appt-1", "slot-9"), 409);
    assert.equal(env.services.ctx.db.appointments.get("appt-1")!.status, "booked");
    const moved = env.services.scheduling.reschedule(anna, "appt-1", "slot-10");
    assert.equal(moved.slotId, "slot-10");
    assert.equal(env.services.ctx.db.appointments.get("appt-1")!.status, "cancelled");
  });

  it("does not let a patient touch another patient's appointment", () => {
    const env = createTestEnv();
    const a = env.services.scheduling.book(user(env, "marco.bianchi"), { slotId: "slot-1", patientId: "p-peter", type: "consultation" });
    expectDomainError(() => env.services.scheduling.cancel(user(env, "anna.keller"), a.id), 404);
  });
});

describe("C1-F5/F6 Operations", () => {
  it("proposes up to 5 OR slots in rooms that have the required equipment", () => {
    const env = createTestEnv();
    const proposals = env.services.scheduling.proposeOrSlots("op-1");
    assert.equal(proposals.length, 5);
    assert.ok(proposals.every((p) => p.roomId === "or-1"), "only OR 1 has a C-arm");
  });

  it("never assigns a room or surgeon twice in overlapping intervals", () => {
    const env = createTestEnv();
    const admin = user(env, "marco.bianchi");
    const meier = user(env, "lukas.meier");
    const [first] = env.services.scheduling.proposeOrSlots("op-1");
    env.services.scheduling.scheduleOperation(admin, "op-1", first.roomId, first.start);
    const op2 = env.services.scheduling.requestOperation(meier, {
      caseId: "case-peter", procedure: "Cardioversion", urgency: "elective", durationMinutes: 60,
      requiredEquipment: [], surgeonId: "u-meier", anaesthetistId: "u-roth",
    });
    // Same team at the same time is a conflict, even in another room.
    expectDomainError(() => env.services.scheduling.scheduleOperation(admin, op2.id, "or-2", first.start), 409);
    const proposals = env.services.scheduling.proposeOrSlots(op2.id);
    assert.ok(proposals.every((p) => p.start !== first.start));
    const all = env.services.ctx.db.operations.find((o) => o.status === "scheduled");
    assert.equal(all.length, 1);
  });

  it("allows only physicians to request and only the scheduling office to confirm", () => {
    const env = createTestEnv();
    expectDomainError(() => env.services.scheduling.requestOperation(user(env, "sarah.rossi"), {
      caseId: "case-peter", procedure: "X", urgency: "elective", durationMinutes: 30, requiredEquipment: [], surgeonId: "u-meier", anaesthetistId: "u-roth",
    }), 403);
    const [p] = env.services.scheduling.proposeOrSlots("op-1");
    expectDomainError(() => env.services.scheduling.scheduleOperation(user(env, "lukas.meier"), "op-1", p.roomId, p.start), 403);
  });
});

describe("C1-F7 Manage beds", () => {
  it("shows occupancy per ward with patient names", () => {
    const env = createTestEnv();
    const beds = env.services.scheduling.wardBeds("ward-cardio-a");
    assert.equal(beds.length, 6);
    assert.equal(beds.find((b) => b.number === "12")!.patientName, "Peter Graf");
    assert.equal(beds.find((b) => b.number === "15")!.status, "blocked");
  });
});
