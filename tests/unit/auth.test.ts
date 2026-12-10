import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BCRYPT_COST, SIGN_IN_FAILED, SIGN_IN_LOCKED } from "../../server/src/services/auth";
import { DomainError } from "../../server/src/model";
import { PASSWORD, world } from "../helpers";

const status = (code: number) => (e: Error & { status?: number }) => e.status === code;

describe("C4-F1 Sign in", () => {
  it("signs in with user name and password; the user name ignores case and spaces", () => {
    const w = world();
    assert.equal(w.services.auth.signIn("lea", PASSWORD).id, "u-lea");
    assert.equal(w.services.auth.signIn("  LEA ", PASSWORD).id, "u-lea");
  });

  it("gives the same generic message for a wrong password and for an unknown user", () => {
    const w = world();
    assert.throws(() => w.services.auth.signIn("lea", "wrong"), { message: SIGN_IN_FAILED });
    assert.throws(() => w.services.auth.signIn("nobody", PASSWORD), { message: SIGN_IN_FAILED });
  });

  it("blocks sign-in for 15 minutes after 5 failed attempts, even with the right password", () => {
    const w = world();
    for (let i = 0; i < 4; i++) assert.throws(() => w.services.auth.signIn("lea", "wrong"), status(401));
    // The fifth failure locks at once and says so, so the sign-in page can disable the button.
    assert.throws(() => w.services.auth.signIn("lea", "wrong"), (e: unknown) => e instanceof DomainError && e.status === 423 && e.details?.retryAfterSeconds === 900);
    assert.throws(() => w.services.auth.signIn("lea", PASSWORD), { message: SIGN_IN_LOCKED });
    w.clock.advanceMinutes(14);
    assert.throws(() => w.services.auth.signIn("lea", PASSWORD), status(423));
    w.clock.advanceMinutes(1);
    assert.equal(w.services.auth.signIn("lea", PASSWORD).id, "u-lea");
  });

  it("counts failures only within 15 minutes and resets them after a successful sign-in", () => {
    const w = world();
    for (let i = 0; i < 4; i++) assert.throws(() => w.services.auth.signIn("lea", "wrong"), status(401));
    w.clock.advanceMinutes(16);
    assert.throws(() => w.services.auth.signIn("lea", "wrong"), status(401));
    assert.equal(w.services.auth.signIn("lea", PASSWORD).id, "u-lea");
    for (let i = 0; i < 4; i++) assert.throws(() => w.services.auth.signIn("lea", "wrong"), status(401));
    assert.equal(w.services.auth.signIn("lea", PASSWORD).id, "u-lea");
  });

  it("an unknown user name is locked the same way, so the response does not reveal it", () => {
    const w = world();
    for (let i = 0; i < 4; i++) assert.throws(() => w.services.auth.signIn("ghost", "x"), status(401));
    assert.throws(() => w.services.auth.signIn("ghost", "x"), status(423));
    assert.throws(() => w.services.auth.signIn("ghost", "x"), status(423));
  });

  it("a deactivated user cannot sign in", () => {
    const w = world();
    w.services.auth.update(w.actor("u-thomas"), "u-nadia", { active: false });
    assert.throws(() => w.services.auth.signIn("nadia", PASSWORD), { message: SIGN_IN_FAILED });
  });
});

describe("C4-F3 Manage user accounts", () => {
  it("creates a user with a bcrypt hash of cost 10 (C5-NF1)", () => {
    const w = world();
    const u = w.services.auth.create({ username: "Marc.Dubois", displayName: "Marc Dubois", role: "nurse", password: "initial-pass" });
    assert.equal(u.username, "marc.dubois");
    const stored = w.services.ctx.store.users.byId(u.id)!;
    assert.match(stored.passwordHash, new RegExp(`^\\$2[ab]\\$${BCRYPT_COST}\\$`));
    assert.ok(!JSON.stringify(u).includes(stored.passwordHash), "the DTO never contains the hash");
    assert.equal(w.services.auth.signIn("marc.dubois", "initial-pass").id, u.id);
  });

  it("validates the input", () => {
    const w = world();
    const ok = { username: "marc", displayName: "Marc Dubois", role: "nurse", password: "initial-pass" };
    assert.throws(() => w.services.auth.create({ ...ok, username: "m" }), status(422));
    assert.throws(() => w.services.auth.create({ ...ok, displayName: " " }), status(422));
    assert.throws(() => w.services.auth.create({ ...ok, role: "surgeon" }), status(422));
    assert.throws(() => w.services.auth.create({ ...ok, password: "short" }), status(422));
    assert.throws(() => w.services.auth.create({ ...ok, username: "lea" }), status(409));
  });

  it("changes role and password; deactivated users keep their entries", () => {
    const w = world();
    const a = w.admit(1);
    w.services.admissions.addNote(w.actor("u-nadia"), a.id, "Restless.");
    w.services.auth.update(w.actor("u-thomas"), "u-nadia", { role: "head_nurse", password: "new-password" });
    assert.equal(w.services.auth.signIn("nadia", "new-password").role, "head_nurse");
    w.services.auth.update(w.actor("u-thomas"), "u-nadia", { active: false });
    assert.equal(w.services.ctx.store.notes.forAdmission(a.id).length, 1);
  });

  it("every user changes their own password with the current one", () => {
    const w = world();
    const lea = w.actor("u-lea");
    assert.throws(() => w.services.auth.changeOwnPassword(lea, "wrong", "new-password"), status(422));
    assert.throws(() => w.services.auth.changeOwnPassword(lea, PASSWORD, "short"), status(422));
    w.services.auth.changeOwnPassword(lea, PASSWORD, "new-password");
    assert.throws(() => w.services.auth.signIn("lea", PASSWORD), status(401));
    assert.equal(w.services.auth.signIn("lea", "new-password").id, "u-lea");
    assert.ok(w.services.ctx.store.users.byId("u-lea")!.passwordHash.startsWith(`$2b$${BCRYPT_COST}$`) || w.services.ctx.store.users.byId("u-lea")!.passwordHash.startsWith(`$2a$${BCRYPT_COST}$`));
  });

  it("an administrator cannot deactivate the own account or change the own role", () => {
    const w = world();
    assert.throws(() => w.services.auth.update(w.actor("u-thomas"), "u-thomas", { active: false }), status(409));
    assert.throws(() => w.services.auth.update(w.actor("u-thomas"), "u-thomas", { role: "nurse" }), status(409));
  });
});
