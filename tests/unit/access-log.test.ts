import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { world } from "../helpers";

describe("C4-F4 Log and view patient data access", () => {
  it("chains every entry to its predecessor with a hash", () => {
    const w = world();
    const a = w.admit(1);
    const p = w.services.admissions.patientOf(a.id);
    w.services.accessLog.record(w.actor("u-lea"), p, "view", "Patient record");
    w.clock.advanceMinutes(1);
    w.services.accessLog.record(w.actor("u-weber"), p, "view", "Trend chart");
    const v = w.services.accessLog.verify();
    assert.equal(v.valid, true);
    assert.ok(v.entries >= 2);
  });

  it("is append-only: the database rejects UPDATE and DELETE (C5-NF2)", () => {
    const w = world();
    w.services.accessLog.record(w.actor("u-lea"), null, "view", "Ward overview");
    assert.throws(() => w.db.run("UPDATE access_log SET what = 'nothing'"), /append-only/);
    assert.throws(() => w.db.run("DELETE FROM access_log"), /append-only/);
  });

  it("detects an entry changed outside the application", () => {
    const w = world();
    for (let i = 0; i < 5; i++) w.services.accessLog.record(w.actor("u-lea"), null, "view", `Entry ${i}`);
    w.db.exec("DROP TRIGGER access_log_no_update");
    w.db.run("UPDATE access_log SET user_id = 'u-nadia' WHERE seq = 3");
    const v = w.services.accessLog.verify();
    assert.equal(v.valid, false);
    assert.equal(v.brokenAt, 3);
  });

  it("filters by patient and period, newest first", () => {
    const w = world();
    const a = w.admit(1);
    const b = w.admit(2);
    const pa = w.services.admissions.patientOf(a.id);
    const pb = w.services.admissions.patientOf(b.id);
    const t1 = w.clock.now().toISOString();
    w.services.accessLog.record(w.actor("u-lea"), pa, "view", "First");
    w.clock.advanceMinutes(10);
    w.services.accessLog.record(w.actor("u-weber"), pb, "view", "Other patient");
    w.clock.advanceMinutes(10);
    const t2 = w.clock.now().toISOString();
    w.services.accessLog.record(w.actor("u-weber"), pa, "change", "Note added");
    const all = w.services.accessLog.query({ patientId: pa });
    assert.deepEqual(all.filter((e) => e.what !== "Admitted" && !e.what.startsWith("Admi")).map((e) => e.what).slice(0, 2), ["Note added", "First"]);
    assert.ok(all.every((e) => e.patientNumber === "1000001"));
    const late = w.services.accessLog.query({ patientId: pa, from: t2 });
    assert.deepEqual(late.map((e) => e.what), ["Note added"]);
    const early = w.services.accessLog.query({ from: t1, to: t2 });
    assert.ok(early.some((e) => e.what === "Other patient"));
    assert.ok(!early.some((e) => e.what === "Note added"));
  });

  it("exports the log as CSV, oldest first, guarded against spreadsheet formulas", () => {
    const w = world();
    const a = w.admit(1, { familyName: "=HYPERLINK(1)" });
    w.services.accessLog.record(w.actor("u-lea"), w.services.admissions.patientOf(a.id), "view", "Patient record");
    const csv = w.services.accessLog.csv({});
    assert.ok(csv.startsWith("﻿"));
    const lines = csv.trim().split(/\r?\n/);
    assert.match(lines[0], /Seq,Date,Time,Staff member/);
    assert.match(lines[lines.length - 1], /Léa Fontaine/);
    assert.ok(!/,=HYPERLINK/.test(csv), "a cell never starts with =");
  });
});
