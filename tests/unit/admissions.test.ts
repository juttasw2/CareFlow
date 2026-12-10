import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCORE_6, world } from "../helpers";

const status = (code: number) => (e: Error & { status?: number }) => e.status === code;

describe("C1-F2 Admit patient and assign monitor", () => {
  it("admits a patient to a free bed with a free monitor and records the first observation", () => {
    const w = world();
    const a = w.admit(7, { supplementalOxygen: true });
    assert.equal(a.bed, 7);
    assert.equal(w.services.ctx.store.assignments.activeForAdmission(a.id)?.monitorId, w.monitorId(7));
    assert.equal(w.services.ctx.store.observations.forAdmission(a.id)[0].supplementalOxygen, true);
  });

  it("rejects an occupied bed, a bed outside the ward and a monitor that is already assigned", () => {
    const w = world();
    w.admit(7);
    assert.throws(() => w.admit(7, { monitor: 8, patientNumber: "2000001" }), status(409));
    assert.throws(() => w.admit(25, { monitor: 9, patientNumber: "2000002" }), status(422));
    assert.throws(() => w.admit(8, { monitor: 7, patientNumber: "2000003" }), /already assigned/);
  });

  it("rejects a deactivated monitor", () => {
    const w = world();
    w.services.monitors.setActive(w.monitorId(9), false);
    assert.throws(() => w.admit(9), /deactivated/);
  });

  it("validates patient number and date of birth", () => {
    const w = world();
    assert.throws(() => w.admit(1, { patientNumber: "12a" }), status(422));
    assert.throws(() => w.admit(1, { dateOfBirth: "1950-02-30" }), status(422));
    assert.throws(() => w.admit(1, { dateOfBirth: "2030-01-01" }), status(422));
  });

  it("reuses a known patient number and rejects one that belongs to someone else", () => {
    const w = world();
    const first = w.admit(1, { patientNumber: "2041873", familyName: "Rochat", dateOfBirth: "1954-03-14" });
    w.services.admissions.discharge(w.actor("u-lea"), first.id);
    const again = w.admit(2, { patientNumber: "2041873", familyName: "ROCHAT", dateOfBirth: "1954-03-14" });
    assert.equal(again.patientId, first.patientId);
    w.services.admissions.discharge(w.actor("u-lea"), again.id);
    assert.throws(() => w.admit(3, { patientNumber: "2041873", familyName: "Müller", dateOfBirth: "1954-03-14" }), /belongs to another patient/);
  });

  it("a patient cannot be admitted twice", () => {
    const w = world();
    w.admit(1, { patientNumber: "2041873" });
    assert.throws(() => w.admit(2, { patientNumber: "2041873", familyName: "Patient1" }), /already admitted/);
  });

  it("discharge frees bed and monitor and closes an open alarm with a note", () => {
    const w = world();
    w.checkIn("u-lea");
    const a = w.admit(4);
    w.send(4, SCORE_6);
    const alarm = w.services.ctx.store.alarms.openFor(a.id)!;
    w.services.admissions.discharge(w.actor("u-lea"), a.id);
    const closed = w.services.ctx.store.alarms.byId(alarm.id)!;
    assert.equal(closed.state, "closed");
    assert.equal(closed.closingNote, "Closed automatically at discharge.");
    // Nobody acknowledged it, so the ward report must not count a response time (C3-F4).
    assert.equal(closed.acknowledgedAt, null);
    assert.equal(closed.acknowledgedBy, null);
    assert.equal(w.services.ctx.store.assignments.activeForMonitor(w.monitorId(4)), undefined);
    assert.doesNotThrow(() => w.admit(4, { patientNumber: "3000004" }));
  });

  it("changes the monitor of an admission; readings of the old monitor are then rejected", () => {
    const w = world();
    const a = w.admit(5);
    w.services.admissions.changeMonitor(a.id, w.monitorId(15));
    assert.equal(w.services.ctx.store.assignments.activeForAdmission(a.id)?.monitorId, w.monitorId(15));
    assert.throws(() => w.send(5), status(409));
    assert.doesNotThrow(() => w.send(15));
  });

  it("notes are trimmed and limited", () => {
    const w = world();
    const a = w.admit(1);
    assert.equal(w.services.admissions.addNote(w.actor("u-weber"), a.id, "  Furosemide 40 mg IV.  ").text, "Furosemide 40 mg IV.");
    assert.throws(() => w.services.admissions.addNote(w.actor("u-lea"), a.id, "   "), status(422));
    assert.throws(() => w.services.admissions.addNote(w.actor("u-lea"), a.id, "x".repeat(5000)), status(422));
  });
});
