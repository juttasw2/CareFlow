import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import type { RequestHandler } from "express";
import { Db } from "./data/db";
import { DemoService } from "./demo/demo-service";
import { WARD } from "./demo/story";
import { createApp } from "./http/app";
import { PushHub } from "./http/push";
import { createServices, TICK_SECONDS } from "./services";
import { hashPassword } from "./services/auth";
import { SystemClock } from "./services/context";
import { MonitorSimulator } from "./simulator";

/**
 * Entry point: data tier, services, scheduler, simulator and web server (A1 Figure 6).
 * Configuration through environment variables, see README.
 */
const PORT = Number(process.env.PORT ?? 3000);
const DEMO = process.env.CAREFLOW_DEMO !== "off";
const SIMULATOR = process.env.SIMULATOR !== "off";
const DB_FILE = process.env.CAREFLOW_DB ?? path.resolve(process.cwd(), "data/careflow.db");
const DEV = process.env.CAREFLOW_DEV === "1" || process.argv.includes("--dev");

async function main() {
  const db = new Db(DB_FILE);
  const clock = new SystemClock();
  const services = createServices(db, clock);
  let push: PushHub | undefined;

  const demo = DEMO ? new DemoService(services, clock, (reason) => push?.reload(reason)) : undefined;
  if (demo) {
    demo.start();
  } else if (!services.ctx.store.wards.first()) {
    // Production start with an empty database: the ward and one administrator account.
    const password = process.env.ADMIN_PASSWORD;
    if (!password || password.length < 8) throw new Error("Set ADMIN_PASSWORD (at least 8 characters) for the first start without demo mode.");
    services.ctx.store.wards.insert(WARD);
    services.ctx.store.users.insert({
      id: services.ctx.newId(), username: "admin", displayName: "Administrator", role: "admin", active: true,
      passwordHash: hashPassword(password), createdAt: clock.now().toISOString(),
    });
  }

  let devMiddleware: RequestHandler | undefined;
  let devIndexHtml: ((url: string) => Promise<string>) | undefined;
  if (DEV) {
    // A real dynamic import: Vite is an ES module, the compiled server is CommonJS.
    type ViteServer = { middlewares: unknown; transformIndexHtml(url: string, html: string): Promise<string> };
    type Vite = { createServer(config: object): Promise<ViteServer> };
    const vite = await (new Function("m", "return import(m)") as (m: string) => Promise<Vite>)("vite");
    // appType "custom": the server answers page requests itself, with 403 for pages of other roles (C4-F2).
    const server = await vite.createServer({ configFile: path.resolve(process.cwd(), "vite.config.mts"), server: { middlewareMode: true }, appType: "custom" });
    devMiddleware = server.middlewares as unknown as RequestHandler;
    const indexFile = path.resolve(process.cwd(), "client/index.html");
    devIndexHtml = async (url) => server.transformIndexHtml(url, await readFile(indexFile, "utf8"));
  }

  const { app, sessionParser } = createApp({
    services, demo, devMiddleware, devIndexHtml,
    sessionSecret: process.env.SESSION_SECRET ?? randomBytes(32).toString("hex"),
    secureCookies: process.env.SECURE_COOKIES === "true",
    requireHttps: process.env.REQUIRE_HTTPS === "true",
  });

  const server = http.createServer(app);
  push = new PushHub(server, sessionParser, services, !!demo);

  // Escalation scheduler: every 30 seconds (A1 Table 3), so escalations arrive 10:00 to 10:30 after the alarm.
  setInterval(() => {
    try {
      services.tick();
    } catch (err) {
      console.error(`[careflow] scheduler: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, TICK_SECONDS * 1000).unref();
  services.tick();

  server.listen(PORT, () => {
    console.log(`CareFlow running on http://localhost:${PORT}${DEV ? " (development)" : ""}`);
    if (demo) {
      console.log("Demo mode: story clock on, presentation at /present; all demo accounts use the password from the README.");
      if (SIMULATOR) new MonitorSimulator(`http://127.0.0.1:${PORT}`, () => demo.feed()).start();
    }
  });

  const shutdown = () => {
    push?.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(`[careflow] failed to start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
