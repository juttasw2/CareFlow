import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import type { RequestHandler, Response } from "express";
import { WebSocketServer, type WebSocket } from "ws";
import type { PushMessage, Role } from "../../../shared/types";
import type { Services } from "../services";

interface Client { ws: WebSocket; userId: string; role: Role; alive: boolean }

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

  /** `personaFrames`: demo mode, where a presentation frame connects as `/ws?as=<user name>`. */
  constructor(server: Server, private readonly sessionParser: RequestHandler, private readonly services: Services, private readonly personaFrames = false) {
    server.on("upgrade", (req, socket, head) => this.upgrade(req, socket, head));
    services.ctx.events.on("changed", (topics) => this.queue(topics));
    services.ctx.events.on("alarm", (e) => {
      const now = services.ctx.clock.now().toISOString();
      this.send({ type: "alarm", event: e.kind, alarmId: e.alarmId, bed: e.bed, priority: e.priority, now }, (c) => c.role !== "admin");
    });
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
    this.sessionParser(req as never, {} as Response, () => {
      const as = this.personaFrames ? new URL(req.url ?? "/", "http://x").searchParams.get("as") : null;
      const userId = (req as IncomingMessage & { session?: { userId?: string } }).session?.userId;
      const user = as ? this.services.ctx.store.users.byUsername(as.toLowerCase()) : userId ? this.services.ctx.store.users.byId(userId) : undefined;
      if (!user || !user.active) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, userId: user.id, role: user.role, alive: true };
        this.clients.add(client);
        ws.on("pong", () => (client.alive = true));
        ws.on("close", () => this.clients.delete(client));
        ws.on("error", () => this.clients.delete(client));
        this.sendTo(client, { type: "hello", now: this.services.ctx.clock.now().toISOString() });
      });
    });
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
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.clients) c.ws.terminate();
    this.wss.close();
  }
}
