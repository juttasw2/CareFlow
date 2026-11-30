import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import session from "express-session";
import { DomainError } from "./model/domain";
import { createApiRouter } from "./routes/api";
import type { Services } from "./services";
import type { DeviceSimulator } from "./simulator";

export interface AppOptions {
  services: Services;
  sessionSecret: string;
  deviceGatewayKey: string;
  simulator?: DeviceSimulator;
  /** Directory with index.html and the compiled client scripts. */
  publicDir?: string;
  /** Send cookies only over HTTPS (production behind TLS, NF-S1). */
  secureCookies?: boolean;
}

export const SESSION_IDLE_MINUTES = 10;

/** Creates the Express application (web server tier of the A1 architecture). */
export function createApp(opts: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Basic security headers (NF-S1/NF-S3); a reverse proxy adds TLS and HSTS in production.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
    next();
  });

  app.use(express.json({ limit: "100kb" }));
  app.use(session({
    name: "careflow.sid",
    secret: opts.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true, // idle timeout: every request extends the session (C4-F1: lock after 10 min inactivity)
    cookie: { httpOnly: true, sameSite: "strict", secure: opts.secureCookies ?? false, maxAge: SESSION_IDLE_MINUTES * 60_000 },
  }));

  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.use("/api", createApiRouter(opts.services, { deviceGatewayKey: opts.deviceGatewayKey, simulator: opts.simulator }));
  app.use("/api", (_req, _res, next) => next(new DomainError(404, "Unknown API route.")));

  const publicDir = opts.publicDir ?? path.resolve(process.cwd(), "client/public");
  app.use(express.static(publicDir));
  app.get("*", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));

  // Maps domain errors to HTTP status codes; hides internals of unexpected errors.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DomainError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    if (err instanceof SyntaxError && "body" in (err as object)) {
      res.status(400).json({ error: "The request body is not valid JSON." });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error." });
  });

  return app;
}
