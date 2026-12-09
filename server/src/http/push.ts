import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import type { RequestHandler, Response } from "express";
import type { SessionData, Store } from "express-session";
import { WebSocketServer, type WebSocket } from "ws";
import type { PushMessage, Role } from "../../../shared/types";
import type { Services } from "../services";
import type { CareFlowApp } from "./app";
import { IDLE_MINUTES } from "./session";

/**
 * A connection. `session` is the signed-in session it belongs to; presentation frames (demo mode)
 * connect as a persona without one.
 */
interface Client { ws: WebSocket; userId: string; alive: boolean; session?: { id: string; store: Store } }

/** Close code for a connection whose session or account is no longer valid; the browser then signs out. */
export const CLOSE_SIGNED_OUT = 4401;

/** How often open connections are checked against their session (sign-out, idle timeout, deactivation). */
const SESSION_CHECK_MS = 15_000;


/** Changes are collected for this long and then sent together. */
const COALESCE_MS = 150;

/**
 * Push channel (A1 Table 3, design decision "Push instead of polling"): tells open dashboards
 * what changed, so they reload within a second (C2-F1, C6-NF1). Messages carry no patient data;
 * the browser fetches the data through the API, which checks the role and logs access.
 */
export class PushHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<Client>();
  private pending = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private heartbeat: NodeJS.Timeout;
  private sessionCheck: NodeJS.Timeout;
  private readonly personaFrames: boolean;
  private readonly realNow: () => number;

  private readonly sessionParser: RequestHandler;

  /**
   * Sessions and the clock of the idle timeout come from the web app itself, so the push channel
   * and the HTTP API always agree on when a session ended. `personaFrames`: demo mode, where a
   * presentation frame connects as `/ws?as=<user name>`.
   */
  constructor(server: Server, http: Pick<CareFlowApp, "sessionParser" | "realNow">, private readonly services: Services, personaFrames = false) {
    this.sessionParser = http.sessionParser;
    this.realNow = http.realNow;
    this.personaFrames = personaFrames;
    server.on("upgrade", (req, socket, head) => this.upgrade(req, socket, head));
    services.ctx.events.on("changed", (topics) => this.queue(topics));
    services.ctx.events.on("alarm", (e) => {
      const now = services.ctx.clock.now().toISOString();
      // The role is read again for every alarm, so a changed role takes effect at once.
      this.send({ type: "alarm", event: e.kind, alarmId: e.alarmId, bed: e.bed, priority: e.priority, now }, (c) => {
        const u = this.activeUser(c);
        return !!u && u.role !== "admin";
      });
    });
    // C4-F1: a connection ends with its session (sign-out, idle timeout) or its account (deactivation).
    services.ctx.events.on("signedOut", (sessionId) => this.end((c) => c.session?.id === sessionId));
    services.ctx.events.on("accountChanged", (userId) => this.end((c) => c.userId === userId && !this.activeUser(c)));
    this.sessionCheck = setInterval(() => this.checkSessions(), SESSION_CHECK_MS);
    this.sessionCheck.unref();
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) {
          c.ws.terminate();
          this.clients.delete(c);
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
    }, 30_000);
    this.heartbeat.unref();
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (!req.url?.startsWith("/ws")) return; // other upgrades (e.g. the Vite dev server) are not ours
    const refuse = (status: string) => {
      socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
      socket.destroy();
    };
    // A browser always sends its origin: only pages of CareFlow itself may open the channel.
    const origin = req.headers.origin;
    if (origin && !sameHost(origin, req.headers.host)) return refuse("403 Forbidden");
    this.sessionParser(req as never, {} as Response, () => {
      const r = req as IncomingMessage & { session?: SessionData; sessionID?: string; sessionStore?: Store };
      const as = this.personaFrames ? new URL(req.url ?? "/", "http://x").searchParams.get("as") : null;
      const userId = r.session?.userId;
      const user = as ? this.services.ctx.store.users.byUsername(as.toLowerCase()) : userId ? this.services.ctx.store.users.byId(userId) : undefined;
      if (!user || !user.active) return refuse("401 Unauthorized");
      if (!as && this.idle(r.session)) return refuse("401 Unauthorized");
      const session = !as && r.sessionID && r.sessionStore ? { id: r.sessionID, store: r.sessionStore } : undefined;
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, userId: user.id, alive: true, session };
        this.clients.add(client);
        ws.on("pong", () => (client.alive = true));
        ws.on("close", () => this.clients.delete(client));
        ws.on("error", () => this.clients.delete(client));
        this.sendTo(client, { type: "hello", now: this.services.ctx.clock.now().toISOString() });
      });
    });
  }

  /** The client's user, if the account still exists and is active. */
  private activeUser(c: Client) {
    const u = this.services.ctx.store.users.byId(c.userId);
    return u && u.active ? u : undefined;
  }

  private idle(s: SessionData | undefined): boolean {
    return !!s?.lastActivity && this.realNow() - s.lastActivity > IDLE_MINUTES * 60_000;
  }

  /** Closes every connection whose session ended, went idle or belongs to a deactivated account. */
  checkSessions() {
    for (const c of this.clients) {
      if (!this.activeUser(c)) {
        this.endClient(c, "account");
        continue;
      }
      if (!c.session) continue;
      c.session.store.get(c.session.id, (err, s) => {
        if (err) return;
        if (!s || s.userId !== c.userId || this.idle(s)) this.endClient(c, s && s.userId === c.userId ? "session-expired" : "signed-out");
      });
    }
  }

  private end(match: (c: Client) => boolean) {
    for (const c of this.clients) if (match(c)) this.endClient(c, "signed-out");
  }

  private endClient(c: Client, reason: string) {
    this.clients.delete(c);
    c.ws.close(CLOSE_SIGNED_OUT, reason);
  }

  private queue(topics: string[]) {
    for (const t of topics) this.pending.add(t);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const all = [...this.pending];
      this.pending.clear();
      this.send({ type: "changed", topics: all, now: this.services.ctx.clock.now().toISOString() });
    }, COALESCE_MS);
  }

  reload(reason: string) {
    this.send({ type: "reload", reason });
  }

  private send(msg: PushMessage, filter: (c: Client) => boolean = () => true) {
    for (const c of this.clients) if (filter(c)) this.sendTo(c, msg);
  }

  private sendTo(c: Client, msg: PushMessage) {
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(msg));
  }

  get size() {
    return this.clients.size;
  }

  close() {
    clearInterval(this.heartbeat);
    clearInterval(this.sessionCheck);
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.clients) c.ws.terminate();
    this.wss.close();
  }
}

function sameHost(origin: string, host: string | undefined): boolean {
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}
