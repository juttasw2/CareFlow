import type { NextFunction, Request, Response } from "express";
import { DomainError, type Role, type User } from "../model/domain";
import type { Services } from "../services";

declare module "express-session" {
  interface SessionData {
    userId?: string;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/** Loads the logged-in user from the session; responds 401 otherwise (C4-F1). */
export function requireAuth(services: Services) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.session.userId ? services.ctx.db.users.get(req.session.userId) : undefined;
    if (!user) return next(new DomainError(401, "Please log in."));
    req.user = user;
    next();
  };
}

/** Restricts a route to the given roles (C4-F2). */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new DomainError(403, "Your role cannot use this function."));
    next();
  };
}

/** The current user; only call after requireAuth. */
export function currentUser(req: Request): User {
  if (!req.user) throw new DomainError(401, "Please log in.");
  return req.user;
}
