import type { NextFunction, Request, Response } from "express";

/** C4-F1: the tablets are shared, so a session ends after 15 minutes without activity. */
export const IDLE_MINUTES = 15;

/** Automatic refreshes of an open page send this header; they neither count as activity nor as a new view. */
export const REFRESH_HEADER = "x-careflow-refresh";

/** Demo mode only: the presentation's device frames name the persona they show in this header. */
export const PERSONA_HEADER = "x-careflow-as";

export function isRefresh(req: Request): boolean {
  return req.get(REFRESH_HEADER) === "1";
}

/**
 * Ends sessions idle for more than 15 minutes. Uses real time (not the demo story clock), so moving
 * the story forward in a presentation does not sign everybody out.
 */
export function idleTimeout(realNow: () => number, personaFrames = false) {
  return (req: Request, res: Response, next: NextFunction) => {
    const s = req.session;
    if (!s?.userId || (personaFrames && req.get(PERSONA_HEADER))) return next();
    const now = realNow();
    if (s.lastActivity && now - s.lastActivity > IDLE_MINUTES * 60_000) {
      s.destroy(() => {
        res.status(401).json({ error: "Your session ended after 15 minutes without activity. Please sign in again.", code: "session-expired" });
      });
      return;
    }
    if (!isRefresh(req)) s.lastActivity = now;
    next();
  };
}
