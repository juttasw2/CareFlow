import { existsSync } from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import session from "express-session";
import { pageAllowed } from "../../../shared/access";
import type { DemoService } from "../demo/demo-service";
import { DomainError } from "../model";
import type { Services } from "../services";
import { createApiRouter, type RouteDef } from "./routes";
import { idleTimeout } from "./session";

export interface AppOptions {
  services: Services;
  sessionSecret: string;
  demo?: DemoService;
  /** Real time for the idle timeout (injectable for tests). */
  realNow?: () => number;
  /** Cookies only over HTTPS (behind the hospital's TLS proxy). */
  secureCookies?: boolean;
  /** C5-NF1: refuse plain HTTP; requests not forwarded as HTTPS are redirected. */
  requireHttps?: boolean;
  /** Built client (dist/client); null when the Vite dev server serves the client. */
  clientDir?: string | null;
  /** Vite middleware in development. */
  devMiddleware?: RequestHandler;
  /** Development: the page HTML transformed by Vite, so pages can be answered with their own status (403). */
  devIndexHtml?: (url: string) => Promise<string>;
}

export interface CareFlowApp {
  app: express.Express;
  sessionParser: RequestHandler;
  routes: RouteDef[];
  /** Real time of the idle timeout (C4-F1); the push channel uses the same clock. */
  realNow: () => number;
}

/** Web server of CareFlow: REST API, sessions, role checks and the web app (A1 Table 3). */
export function createApp(opts: AppOptions): CareFlowApp {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  if (opts.requireHttps) {
    app.use((req, res, next) => {
      if (req.secure) return next();
      if (req.method === "GET" || req.method === "HEAD") return res.redirect(308, `https://${req.get("host")}${req.originalUrl}`);
      res.status(403).json({ error: "HTTPS is required." });
    });
  }

  const dev = !!opts.devMiddleware;
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    // The presentation (demo mode only) shows the app in device frames of its own origin.
    res.setHeader("X-Frame-Options", opts.demo ? "SAMEORIGIN" : "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (opts.requireHttps) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    // C5-NF3: the page may only talk to this server; fonts are bundled, nothing is loaded from elsewhere.
    if (!dev) {
      res.setHeader("Content-Security-Policy",
        `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self' ws: wss:; frame-ancestors ${opts.demo ? "'self'" : "'none'"}; base-uri 'none'; form-action 'self'`);
    }
    next();
  });

  const sessionParser = session({
    name: "careflow.sid",
    secret: opts.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: { httpOnly: true, sameSite: "strict", secure: opts.secureCookies ?? false, maxAge: 12 * 60 * 60_000 },
  });
  app.use(sessionParser);
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok", time: opts.services.ctx.clock.now().toISOString() }));

  const realNow = opts.realNow ?? Date.now;
  const { router, routes } = createApiRouter(opts.services, opts.demo, realNow);
  app.use("/api", idleTimeout(realNow, !!opts.demo), router);
  app.use("/api", (_req, _res, next) => next(new DomainError(404, "Unknown API route.")));

  // Pages: other roles get 403 (C4-F2); the web app then shows "Access denied".
  const pageStatus = (req: Request): number => {
    // Demo mode: the presentation's device frames (?frame=) show other personas; their API calls are checked per persona.
    if (opts.demo && typeof req.query.frame === "string") return 200;
    const userId = req.session?.userId;
    const user = userId ? opts.services.ctx.store.users.byId(userId) : undefined;
    return user && !pageAllowed(req.path, user.role) ? 403 : 200;
  };

  if (opts.devMiddleware) {
    const devIndexHtml = opts.devIndexHtml;
    app.use(opts.devMiddleware);
    if (devIndexHtml) {
      app.get("*", async (req, res, next) => {
        if (path.extname(req.path)) return next();
        try {
          res.status(pageStatus(req)).set("Cache-Control", "no-store").type("html").send(await devIndexHtml(req.originalUrl));
        } catch (err) {
          next(err);
        }
      });
    }
  } else {
    const clientDir = opts.clientDir === undefined ? path.resolve(process.cwd(), "dist/client") : opts.clientDir;
    if (clientDir && existsSync(clientDir)) {
      app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
      app.get("*", (req, res) => {
        if (path.extname(req.path)) return res.status(404).end();
        // Pages are never cached: each answer carries the current role check and headers.
        res.status(pageStatus(req)).set("Cache-Control", "no-store").sendFile(path.join(clientDir, "index.html"));
      });
    } else {
      app.get("*", (req, res) => {
        res.status(pageStatus(req)).type("text/plain").send("CareFlow API is running. Build the web app with `npm run build` to use it in the browser.");
      });
    }
  }

  // Maps domain errors to HTTP status codes; hides internals of unexpected errors.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DomainError) {
      res.status(err.status).json({ ...err.details, error: err.message, code: err.code });
      return;
    }
    if (err instanceof SyntaxError && "body" in (err as object)) {
      res.status(400).json({ error: "The request body is not valid JSON." });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/.test(message)) {
      res.status(409).json({ error: "This conflicts with data that changed in the meantime. Reload and try again." });
      return;
    }
    // Only the error type and message are logged, never request bodies (no passwords or vital signs in logs, C5-NF1).
    console.error(`[careflow] ${err instanceof Error ? err.name : "Error"}: ${message}`);
    res.status(500).json({ error: "Internal server error." });
  });

  return { app, sessionParser, routes, realNow };
}
