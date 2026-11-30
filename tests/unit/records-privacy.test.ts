import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DomainError } from "../../server/src/model/domain";
import { AuditService } from "../../server/src/services/audit-service";
import { createTestEnv, user } from "../helpers";

const status = (code: number) => (e: unknown) => e instanceof DomainError && e.status === code;

describe("C4-F2 Role-based access control", () => {
  it("lets the treatment team read the record and blocks staff of other departments", () => {
    const env = createTestEnv();
    assert.equal(env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-peter").accessBasis, "treatment-team");
    assert.throws(() => env.services.ehr.getRecord(user(env, "lea.fischer"), "p-peter"), status(403));
    assert.throws(() => env.services.ehr.getRecord(user(env, "julia.weber"), "p-peter"), status(403));
    assert.throws(() => env.services.ehr.getRecord(user(env, "anna.keller"), "p-peter"), status(403));
    assert.equal(env.services.ehr.getRecord(user(env, "anna.keller"), "p-anna").accessBasis, "self");
  });
});

describe("C4-F3 Manage patient consent", () => {
  it("hides restricted sections from everyone except the responsible physician", () => {
    const env = createTestEnv();
    const nurse = env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-anna");
    assert.ok(!nurse.notes.some((n) => n.section === "psychiatry"));
    assert.deepEqual(nurse.hiddenSections, ["psychiatry"]);
    const doc = env.services.ehr.getRecord(user(env, "lukas.meier"), "p-anna");
    assert.ok(doc.notes.some((n) => n.section === "psychiatry"));
  });

  it("applies changes immediately and keeps a versioned history", () => {
    const env = createTestEnv();
    const anna = user(env, "anna.keller");
    env.services.portal.changeConsent(anna, { type: "restrict-section", section: "psychiatry", granted: false });
    assert.ok(env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-anna").notes.some((n) => n.section === "psychiatry"));
    const { current, history } = env.services.portal.consents(anna);
    assert.equal(history.length, 3);
    assert.equal(current.find((c) => c.type === "restrict-section")!.granted, false);
    assert.ok(history.find((c) => c.version === 1)!.validTo, "old version is closed");
  });
});

describe("C4-F4 Emergency access (break-the-glass)", () => {
  it("requires a justification, grants 24 h access, notifies DPO and responsible physician", () => {
    const env = createTestEnv();
    const lea = user(env, "lea.fischer");
    const notify = (id: string, t: string, b: string) => env.services.notifications.notify(id, t, b);
    assert.throws(() => env.services.access.breakTheGlass(lea, "p-anna", "short", notify), status(422));
    env.services.access.breakTheGlass(lea, "p-anna", "Patient collapsed in the corridor", notify);
    const rec = env.services.ehr.getRecord(lea, "p-anna");
    assert.equal(rec.accessBasis, "break-the-glass");
    assert.ok(!rec.notes.some((n) => n.section === "psychiatry"), "restricted section stays hidden");
    assert.ok(env.services.notifications.listFor("u-frei").some((n) => n.title === "Emergency access used"));
    assert.ok(env.services.notifications.listFor("u-meier").some((n) => n.title === "Emergency access used"));
    env.clock.advanceHours(25);
    assert.throws(() => env.services.ehr.getRecord(lea, "p-anna"), status(403));
  });

  it("appears in the DPO report with user, patient and reason (100 %)", () => {
    const env = createTestEnv();
    const notify = () => undefined;
    env.services.access.breakTheGlass(user(env, "lea.fischer"), "p-anna", "Resuscitation team call", notify);
    env.services.access.breakTheGlass(user(env, "nina.huber"), "p-peter", "Urgent consultation needed", notify);
    const report = env.services.audit.unusualAccessReport();
    assert.equal(report.breakTheGlass.length, 2);
    assert.ok(report.breakTheGlass.every((e) => e.userId && e.patientId && e.justification && e.timestamp));
  });
});

describe("C4-F5 Audit log", () => {
  it("logs every record read and keeps a valid hash chain", () => {
    const env = createTestEnv();
    env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-peter");
    env.services.ehr.getRecord(user(env, "lukas.meier"), "p-peter");
    const reads = env.services.audit.query({ patientId: "p-peter", action: "read" });
    assert.equal(reads.length, 2);
    assert.deepEqual(env.services.audit.verify(), { valid: true, entries: 2 });
  });

  it("detects any change to a stored entry", () => {
    const env = createTestEnv();
    for (let i = 0; i < 5; i++) env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-peter");
    const copy = env.services.ctx.db.audit.all().map((e) => ({ ...e }));
    copy[2].userId = "u-someone-else";
    assert.deepEqual(new AuditService(env.services.ctx).verify(copy), { valid: false, entries: 5, brokenAt: 3 });
    const removed = copy.filter((_, i) => i !== 1);
    assert.equal(new AuditService(env.services.ctx).verify(removed).valid, false);
  });

  it("stores entries immutably", () => {
    const env = createTestEnv();
    env.services.ehr.getRecord(user(env, "sarah.rossi"), "p-peter");
    const entry = env.services.ctx.db.audit.all()[0] as { userId: string };
    assert.ok(Object.isFrozen(entry));
    try { entry.userId = "x"; } catch { /* strict mode throws, sloppy mode ignores */ }
    assert.equal(env.services.ctx.db.audit.all()[0].userId, "u-rossi");
    assert.equal(env.services.audit.verify().valid, true);
  });

  it("reports bulk access of more than 50 records per hour", () => {
    const env = createTestEnv();
    for (let i = 0; i < 51; i++) env.services.audit.log(user(env, "sarah.rossi"), "read", "patient-record", `p-${i}`);
    assert.equal(env.services.audit.unusualAccessReport().bulkAccess.length, 1);
  });
});

describe("C4-F6 Export personal data", () => {
  it("exports all data of the patient and logs the export", () => {
    const env = createTestEnv();
    const data = env.services.portal.export(user(env, "anna.keller"));
    assert.equal(data.patient!.id, "p-anna");
    assert.equal(data.appointments.length, 1);
    assert.equal(data.notes.length, 2);
    assert.equal(env.services.audit.query({ action: "export" }).length, 1);
  });
});

describe("C3-F2 / C3-F4 Transfer between departments", () => {
  it("runs the full flow with exactly one responsible team at each moment", () => {
    const env = createTestEnv();
    const t = env.services.transfers;
    const edNurse = user(env, "nina.huber");
    const cardioNurse = user(env, "sarah.rossi");
    const responsible = () => env.services.ctx.db.cases.get("case-maria")!.departmentId;

    assert.throws(() => t.request(cardioNurse, { patientId: "p-maria", toDepartmentId: "dep-cardio", reason: "x", urgency: "urgent" }), status(403));
    const req = t.request(edNurse, { patientId: "p-maria", toDepartmentId: "dep-cardio", reason: "NSTEMI confirmed", urgency: "urgent" });
    assert.equal(responsible(), "dep-ed");
    assert.throws(() => t.accept(edNurse, req.id, "bed-c10"), status(403), "sender cannot accept");
    assert.throws(() => t.accept(cardioNurse, req.id, "bed-c12"), status(409), "occupied bed");

    t.accept(cardioNurse, req.id, "bed-c10");
    assert.equal(env.services.ctx.db.beds.get("bed-c10")!.status, "reserved");
    assert.equal(responsible(), "dep-ed");
    assert.equal(env.services.ehr.getRecord(cardioNurse, "p-maria").accessBasis, "transfer-target");

    const dep = t.depart(edNurse, req.id);
    assert.deepEqual(dep.unpairedDevices, ["MON-1002"]);
    assert.equal(responsible(), "dep-ed");

    assert.throws(() => t.arrive(edNurse, req.id), status(403));
    const done = t.arrive(cardioNurse, req.id);
    assert.equal(done.status, "completed");
    assert.equal(responsible(), "dep-cardio");
    assert.equal(env.services.ctx.db.beds.get("bed-c10")!.status, "occupied");
    assert.equal(env.services.ctx.db.beds.get("bed-e2")!.status, "free");
    assert.equal(env.services.ehr.getRecord(cardioNurse, "p-maria").accessBasis, "treatment-team");
    assert.deepEqual(done.history.map((h) => h.status), ["requested", "accepted", "in-transit", "completed"]);
  });

  it("generates a complete summary and blocks acceptance while mandatory data is missing", () => {
    const env = createTestEnv();
    const t = env.services.transfers;
    env.services.monitoring.ingest({ serialNo: "MON-1002", readings: [{ vitalSign: "heartRate", value: 92 }] });
    const req = t.request(user(env, "nina.huber"), { patientId: "p-maria", toDepartmentId: "dep-cardio", reason: "NSTEMI", urgency: "urgent" });
    const s = t.summary(user(env, "sarah.rossi"), req.id);
    assert.equal(s.mainDiagnosis, "Suspected NSTEMI");
    assert.deepEqual(s.allergies, ["Iodinated contrast"]);
    assert.deepEqual(s.openOrders, ["Repeat troponin in 3 h"]);
    assert.equal(s.lastVitalSigns[0].value, 92);
    assert.deepEqual(s.missingMandatoryFields, []);

    const maria = env.services.ctx.db.patients.get("p-maria")!;
    env.services.ctx.db.patients.update({ ...maria, mainDiagnosis: undefined });
    assert.throws(() => t.accept(user(env, "sarah.rossi"), req.id, "bed-c10"), (e: unknown) =>
      e instanceof DomainError && e.status === 422 && JSON.stringify(e.details).includes("mainDiagnosis"));
  });

  it("generates the summary in under 5 seconds", () => {
    const env = createTestEnv();
    const req = env.services.transfers.request(user(env, "nina.huber"), { patientId: "p-maria", toDepartmentId: "dep-cardio", reason: "NSTEMI", urgency: "urgent" });
    const start = performance.now();
    env.services.transfers.summary(user(env, "sarah.rossi"), req.id);
    assert.ok(performance.now() - start < 5000);
  });
});
