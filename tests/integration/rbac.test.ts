import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { ALL_ROLES, PAGE_ROLES, pageAllowed } from "../../shared/access";
import type { Role } from "../../shared/types";
import { httpWorld, usernameOf } from "./http";

/**
 * C4-F2 Role-based access: every API route is called with every role, and without a session.
 * The route list comes from the router itself, so a new route cannot be forgotten here.
 */
describe("C4-F2 Role-based access (every route × every role)", () => {
  const w = httpWorld();
  const routes = w.http.routes.filter((r) => r.access !== "public" && r.access !== "device");
  const url = (path: string) => "/api" + path.replace(/:id/g, "does-not-exist");

  it("covers the API", () => {
    assert.ok(routes.length >= 30, `${routes.length} protected routes`);
    assert.ok(w.http.routes.some((r) => r.access === "device"), "the monitor route is protected by an API key");
  });

  it("every protected route answers 401 without a session", async () => {
    for (const r of routes) {
      const res = await request(w.http.app)[r.method](url(r.path)).send({});
      assert.equal(res.status, 401, `${r.method.toUpperCase()} ${r.path}`);
    }
  });

  for (const role of ALL_ROLES) {
    it(`role ${role}: 403 for routes of other roles, never 401 or 403 (forbidden) for its own`, async () => {
      const agent = await w.login(usernameOf(role));
      for (const r of routes) {
        const allowed = (r.access as Role[]).includes(role);
        const res = await agent[r.method](url(r.path)).send({});
        const label = `${role} ${r.method.toUpperCase()} ${r.path} → ${res.status}`;
        if (allowed) {
          assert.notEqual(res.status, 401, label);
          assert.notEqual(res.body?.code, "forbidden", label);
        } else {
          assert.equal(res.status, 403, label);
          assert.equal(res.body.code, "forbidden", label);
        }
      }
    });
  }

  it("the monitor route needs an API key, not a session", async () => {
    const thomas = await w.login("thomas");
    assert.equal((await thomas.post("/api/monitor/readings").send({ parameter: "pulse", value: 80 })).status, 401);
  });

  it("pages of other roles are answered with HTTP 403", async () => {
    for (const role of ALL_ROLES) {
      const agent = await w.login(usernameOf(role));
      for (const { prefix } of PAGE_ROLES) {
        const res = await agent.get(prefix);
        assert.equal(res.status, pageAllowed(prefix, role) ? 200 : 403, `${role} ${prefix}`);
      }
    }
  });

  it("matches the access table of the specification", () => {
    const table: Record<string, Role[]> = {
      "/ward": ["nurse", "head_nurse", "doctor"],
      "/escalations": ["doctor"],
      "/handover": ["nurse", "head_nurse"],
      "/report": ["head_nurse"],
      "/admin/users": ["admin"],
      "/admin/access-log": ["admin"],
    };
    for (const [page, roles] of Object.entries(table)) {
      for (const role of ALL_ROLES) assert.equal(pageAllowed(page, role), roles.includes(role), `${role} ${page}`);
    }
  });
});
