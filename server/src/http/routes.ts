import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { ALL_ROLES, CLINICAL, NURSES, START_PAGE } from "../../../shared/access";
import { isoWeekOf } from "../../../shared/time";
import type { MetaDto, Role, SessionDto } from "../../../shared/types";
import type { DemoService } from "../demo/demo-service";
import { DomainError, type Actor } from "../model";
import type { Services } from "../services";
import { userDto } from "../services/dto";
import { IDLE_MINUTES, isRefresh, PERSONA_HEADER } from "./session";

export type Access = Role[] | "public" | "device";

export interface RouteDef {
  method: "get" | "post" | "put" | "patch";
  path: string;
  access: Access;
  /** Example path parameters for the role test (C4-F2). */
}

type Handler = (req: Request, res: Response, actor: Actor) => unknown;

declare module "express-session" {
  interface SessionData {
    userId?: string;
    lastActivity?: number;
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * REST API of CareFlow (specs/design.md). Every route declares which roles may call it; the
 * declarations are exported so the role test can call every route with every role (C4-F2).
 */
export function createApiRouter(services: Services, demo: DemoService | undefined, realNow: () => number = Date.now): { router: Router; routes: RouteDef[] } {
  const router = express.Router();
  const routes: RouteDef[] = [];

  const actorOf = (req: Request): Actor | null => {
    // Presentation mode (demo only): each device frame acts as one persona without signing in.
    const as = demo ? req.get(PERSONA_HEADER) : undefined;
    if (as) {
      const u = services.ctx.store.users.byUsername(as.trim().toLowerCase());
      return u && u.active ? { id: u.id, role: u.role, displayName: u.displayName } : null;
    }
    const id = req.session?.userId;
    if (!id) return null;
    const u = services.ctx.store.users.byId(id);
    if (!u || !u.active) return null;
    return { id: u.id, role: u.role, displayName: u.displayName };
  };

  function add(method: RouteDef["method"], path: string, access: Access, handler: Handler) {
    routes.push({ method, path, access });
    router[method](path, async (req: Request, res: Response, next: NextFunction) => {
      try {
        let actor: Actor | null = null;
        if (access !== "public" && access !== "device") {
          actor = actorOf(req);
          if (!actor) throw new DomainError(401, "Please sign in.", "signed-out");
          if (!access.includes(actor.role)) throw new DomainError(403, "Access denied. Your role cannot use this function.", "forbidden");
        }
        const result = await handler(req, res, actor as Actor);
        if (!res.headersSent) res.json(result ?? { ok: true });
      } catch (err) {
        next(err);
      }
    });
  }

  /** Logs views of patient data, but not the automatic 5-second refreshes of a page already open (C4-F4). */
  const logView = (req: Request, actor: Actor, patientIds: string[], what: string) => {
    if (!isRefresh(req)) services.accessLog.recordMany(actor, patientIds, "view", what);
  };
  const logChange = (actor: Actor, admissionId: string, what: string, action: "change" | "create" = "change") => {
    services.accessLog.record(actor, services.admissions.patientOf(admissionId), action, what);
  };

  /* ---------------- Public ---------------- */

  add("get", "/meta", "public", (): MetaDto => ({
    demo: !!demo, now: services.ctx.clock.now().toISOString(), ward: services.ctx.ward(), timeZone: "Europe/Zurich",
  }));

  // C4-F1 Sign in
  add("post", "/auth/login", "public", async (req) => {
    const user = services.auth.signIn(str(req.body?.username), str(req.body?.password));
    // Outside the presentation the story clock runs with real time, so readings, trends and timers move.
    demo?.resume();
    await new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    req.session.userId = user.id;
    req.session.lastActivity = realNow();
    const dto: SessionDto = { user: userDto(user), startPage: START_PAGE[user.role], idleMinutes: IDLE_MINUTES };
    return dto;
  });

  add("post", "/auth/logout", "public", async (req) => {
    const sessionId = req.sessionID;
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    services.ctx.events.emit("signedOut", sessionId);
    return { ok: true };
  });

  // C4-F3: users change their own password (administrators still set initial and reset passwords).
  add("post", "/auth/password", ALL_ROLES, (req, _res, actor) => {
    services.auth.changeOwnPassword(actor, str(req.body?.currentPassword), str(req.body?.newPassword));
    return { ok: true };
  });

  add("get", "/auth/session", ALL_ROLES, (_req, _res, actor): SessionDto => {
    const u = services.ctx.store.users.byId(actor.id)!;
    return { user: userDto(u), startPage: START_PAGE[u.role], idleMinutes: IDLE_MINUTES };
  });

  /* ---------------- Monitors: C1-F3 Receive vital signs ---------------- */

  add("post", "/monitor/readings", "device", (req) => {
    const body = req.body ?? {};
    const readings = Array.isArray(body.readings) ? body.readings : [body];
    if (readings.length === 0 || readings.length > 50) throw new DomainError(422, "Send 1 to 50 readings per request.");
    return services.scoring.ingest(req.get("x-api-key"), readings);
  });

  /* ---------------- Ward: C2-F1, C1-F6, C1-F2, C1-F4 ---------------- */

  add("get", "/ward", CLINICAL, (req, _res, actor) => {
    const dto = services.ward.dashboard();
    logView(req, actor, dto.tiles.map((t) => services.admissions.patientOf(t.admissionId)), "Ward dashboard");
    return dto;
  });

  add("get", "/admissions/:id", CLINICAL, (req, _res, actor) => {
    const dto = services.ward.detail(req.params.id);
    logView(req, actor, [dto.patientId], "Patient record");
    return dto;
  });

  add("get", "/admissions/:id/trend", CLINICAL, (req, _res, actor) => {
    const dto = services.ward.trend(req.params.id, Number(req.query.hours ?? 6));
    logView(req, actor, [services.admissions.patientOf(req.params.id)], "Trend");
    return dto;
  });

  add("post", "/admissions", NURSES, (req, _res, actor) => {
    const adm = services.admissions.admit(actor, req.body ?? {});
    logChange(actor, adm.id, "Admission and monitor assignment", "create");
    return { admissionId: adm.id };
  });

  add("post", "/admissions/:id/observations", NURSES, (req, _res, actor) => {
    const dto = services.scoring.recordObservation(actor, req.params.id, req.body?.consciousness, req.body?.supplementalOxygen);
    logChange(actor, req.params.id, "Manual observation");
    return dto;
  });

  add("post", "/admissions/:id/notes", CLINICAL, (req, _res, actor) => {
    const dto = services.admissions.addNote(actor, req.params.id, req.body?.text);
    logChange(actor, req.params.id, "Note");
    return dto;
  });

  add("post", "/admissions/:id/discharge", NURSES, (req, _res, actor) => {
    services.admissions.discharge(actor, req.params.id);
    logChange(actor, req.params.id, "Discharge");
    return { ok: true };
  });

  add("put", "/admissions/:id/monitor", NURSES, (req, _res, actor) => {
    const monitorId = req.body?.monitorId === null ? null : str(req.body?.monitorId) || null;
    services.admissions.changeMonitor(req.params.id, monitorId);
    logChange(actor, req.params.id, monitorId ? "Monitor changed" : "Monitor removed");
    return { ok: true };
  });

  add("get", "/monitors/free", NURSES, () => services.monitors.free());

  /* ---------------- Alarms: C2-F2 to C2-F5 ---------------- */

  add("get", "/alarms", CLINICAL, (req, _res, actor) => {
    const scope = req.query.scope === "mine" ? "mine" : req.query.scope === "shift" ? "shift" : "open";
    const list = services.alarms.list(scope, actor);
    logView(req, actor, [...new Set(list.map((a) => services.admissions.patientOf(a.admissionId)))], "Alarm list");
    return list;
  });

  add("post", "/alarms/:id/acknowledge", NURSES, (req, _res, actor) => {
    const dto = services.alarms.acknowledge(actor, req.params.id);
    logChange(actor, dto.admissionId, "Alarm acknowledged");
    return dto;
  });

  add("post", "/alarms/:id/close", CLINICAL, (req, _res, actor) => {
    const dto = services.alarms.close(actor, req.params.id, str(req.body?.note));
    logChange(actor, dto.admissionId, "Alarm closed with note");
    return dto;
  });

  /* ---------------- Shifts ---------------- */

  add("get", "/shifts", CLINICAL, (_req, _res, actor) => services.shifts.status(actor));

  add("post", "/shifts/check-in", CLINICAL, (req, _res, actor) => services.shifts.checkIn(actor, req.body?.which === "next" ? "next" : "current"));

  /* ---------------- Handover: C3-F1 to C3-F3 ---------------- */

  add("get", "/handover", NURSES, (req, _res, actor) => {
    const bed = req.query.bed ? Number(req.query.bed) : undefined;
    const dto = services.handover.get(actor, bed);
    logView(req, actor, dto.items.map((i) => services.admissions.patientOf(i.admissionId)), "Handover summary");
    return dto;
  });

  add("put", "/handover/items/:id/remark", NURSES, (req, _res, actor) => {
    const dto = services.handover.remark(actor, req.params.id, req.body?.remark);
    logChange(actor, dto.admissionId, "Handover remark");
    return dto;
  });

  add("post", "/handover/items/:id/confirm", NURSES, (req, _res, actor) => {
    const dto = services.handover.confirm(actor, req.params.id);
    logChange(actor, dto.admissionId, "Handover confirmed");
    return dto;
  });

  /* ---------------- Ward report: C3-F4 ---------------- */

  const week = (req: Request) => str(req.query.week) || isoWeekOf(services.ctx.clock.now());

  add("get", "/report", ["head_nurse"], (req) => services.report.week(week(req)));

  add("get", "/report.csv", ["head_nurse"], (req, res) => {
    const w = week(req);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="careflow-ward-report-${w}.csv"`);
    res.send(services.report.csv(w));
  });

  /* ---------------- Administration: C4-F3, C1-F1, C4-F4 ---------------- */

  add("get", "/users", ["admin"], () => services.auth.list());
  add("post", "/users", ["admin"], (req) => services.auth.create(req.body ?? {}));
  add("patch", "/users/:id", ["admin"], (req, _res, actor) => services.auth.update(actor, req.params.id, req.body ?? {}));

  add("get", "/monitors", ["admin"], () => services.monitors.list());
  add("post", "/monitors", ["admin"], (req, _res, actor) => services.monitors.register(actor, str(req.body?.serialNumber), str(req.body?.type)));
  add("patch", "/monitors/:id", ["admin"], (req) => {
    if (typeof req.body?.active !== "boolean") throw new DomainError(422, "Send active: true or false.");
    return services.monitors.setActive(req.params.id, req.body.active);
  });
  add("get", "/monitors/rejected", ["admin"], () => services.monitors.rejected(50));

  const logQuery = (req: Request) => ({
    patientId: str(req.query.patientId) || undefined,
    from: str(req.query.from) ? new Date(str(req.query.from)).toISOString() : undefined,
    to: str(req.query.to) ? new Date(str(req.query.to)).toISOString() : undefined,
  });
  const validDates = (req: Request) => {
    for (const k of ["from", "to"]) if (str(req.query[k]) && Number.isNaN(Date.parse(str(req.query[k])))) throw new DomainError(422, "Invalid date in the period filter.");
  };

  add("get", "/access-log", ["admin"], (req) => {
    validDates(req);
    return services.accessLog.query({ ...logQuery(req), limit: 500 });
  });
  add("get", "/access-log.csv", ["admin"], (req, res, actor) => {
    validDates(req);
    const q = logQuery(req);
    const csv = services.accessLog.csv(q);
    services.accessLog.record(actor, q.patientId ?? null, "export", "Access log CSV for the data protection officer");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="careflow-access-log.csv"`);
    res.send(csv);
  });
  add("get", "/access-log/verify", ["admin"], () => services.accessLog.verify());
  add("get", "/access-log/patients", ["admin"], () => services.accessLog.patients());

  /* ---------------- Demo mode: story clock and presentation ---------------- */

  if (demo) {
    // Public like the demo accounts themselves: the presentation runs without signing in.
    add("get", "/demo", "public", () => demo.status());
    add("post", "/demo/load", "public", (req) => demo.load(str(req.body?.scene)));
    add("post", "/demo/goto", "public", (req) => demo.goto(Number(req.body?.minute), typeof req.body?.scene === "string" ? req.body.scene : null));
    // The presentation asks for its live steps when it opens, so moving to a step is instant.
    add("post", "/demo/prepare", "public", (req) =>
      demo.prepare(Array.isArray(req.body?.minutes) ? req.body.minutes.map(Number) : []));
    add("post", "/demo/advance", "public", (req) => demo.advance(Number(req.body?.minutes)));
    add("post", "/demo/clock", "public", (req) => demo.setRunning(req.body?.running === true));
    // Opening the app outside the presentation lets a story clock the presentation stopped run again (C1-F6).
    add("post", "/demo/resume", "public", () => { demo.resume(); return demo.status(); });
  }

  return { router, routes };
}
