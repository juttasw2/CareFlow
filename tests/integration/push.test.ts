import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, describe, it } from "node:test";
import request from "supertest";
import WebSocket from "ws";
import { CLOSE_SIGNED_OUT, PushHub } from "../../server/src/http/push";
import { PASSWORD } from "../helpers";
import { httpWorld } from "./http";

/**
 * The push channel ends with the session it was opened in (C4-F1: sign-out and the 15-minute idle
 * timeout on shared tablets) and with the account (C4-F3: deactivation), so a tablet left open
 * receives no more alarms.
 */
async function liveServer() {
  const w = httpWorld();
  const server: Server = createServer(w.http.app);
  const push = new PushHub(server, w.http, w.services);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookieOf = async (username: string) => {
    const res = await request(base).post("/api/auth/login").send({ username, password: PASSWORD });
    return String(res.headers["set-cookie"]).split(";")[0];
  };
  /** Opens the channel; resolves once open, or with the HTTP status the upgrade was refused with. */
  const connect = (cookie: string, origin?: string) =>
    new Promise<{ ws?: WebSocket; refused?: number }>((resolve) => {
      const headers: Record<string, string> = { cookie };
      if (origin) headers.origin = origin;
      const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers });
      ws.once("open", () => resolve({ ws }));
      ws.once("unexpected-response", (_req, res) => resolve({ refused: res.statusCode }));
      ws.once("error", () => {});
    });
  const closed = (ws: WebSocket) =>
    new Promise<{ code: number; reason: string }>((resolve) => ws.once("close", (code, reason) => resolve({ code, reason: String(reason) })));
  const stop = async () => {
    push.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { w, push, base, cookieOf, connect, closed, stop };
}

describe("push channel follows the session (C4-F1, C4-F3)", () => {
  const servers: Awaited<ReturnType<typeof liveServer>>[] = [];
  const start = async () => {
    const s = await liveServer();
    servers.push(s);
    return s;
  };
  after(async () => {
    for (const s of servers) await s.stop();
  });

  it("C4-F1 signing out closes the open push connection at once", async () => {
    const { base, cookieOf, connect, closed } = await start();
    const cookie = await cookieOf("lea");
    const { ws } = await connect(cookie);
    assert.ok(ws);
    const end = closed(ws);
    await request(base).post("/api/auth/logout").set("cookie", cookie).expect(200);
    assert.equal((await end).code, CLOSE_SIGNED_OUT);
    assert.equal((await connect(cookie)).refused, 401, "the old cookie cannot reopen it");
  });

  it("C4-F1 a connection idle for more than 15 minutes is closed and cannot reconnect", async () => {
    const { w, push, cookieOf, connect, closed } = await start();
    const cookie = await cookieOf("lea");
    const { ws } = await connect(cookie);
    assert.ok(ws);
    w.idle(14);
    push.checkSessions();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(ws.readyState, WebSocket.OPEN, "14 minutes: still open");
    const end = closed(ws);
    w.idle(2);
    push.checkSessions();
    assert.deepEqual(await end, { code: CLOSE_SIGNED_OUT, reason: "session-expired" });
    assert.equal((await connect(cookie)).refused, 401);
  });

  it("C4-F3 deactivating an account closes its connections and stops its alarms", async () => {
    const { cookieOf, connect, closed, base } = await start();
    const lea = await cookieOf("lea");
    const { ws } = await connect(lea);
    assert.ok(ws);
    const end = closed(ws);
    const admin = await cookieOf("thomas");
    await request(base).patch("/api/users/u-lea").set("cookie", admin).send({ active: false }).expect(200);
    assert.equal((await end).code, CLOSE_SIGNED_OUT);
    assert.equal((await connect(lea)).refused, 401);
  });

  it("refuses a connection from a page of another origin", async () => {
    const { base, cookieOf, connect } = await start();
    const cookie = await cookieOf("lea");
    assert.equal((await connect(cookie, "http://evil.example")).refused, 403);
    const { ws } = await connect(cookie, base);
    assert.ok(ws, "its own origin is accepted");
    ws.close();
  });
});
