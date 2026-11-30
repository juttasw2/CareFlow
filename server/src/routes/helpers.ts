import type { Request } from "express";
import { DomainError, type User } from "../model/domain";

/** Reads a required string field from the JSON body. */
export function str(req: Request, field: string, required = true): string {
  const v = (req.body ?? {})[field];
  if (v === undefined || v === null || v === "") {
    if (required) throw new DomainError(422, `Field "${field}" is required.`);
    return "";
  }
  if (typeof v !== "string") throw new DomainError(422, `Field "${field}" must be text.`);
  return v;
}

/** Reads an optional number field from the JSON body. */
export function num(req: Request, field: string): number | undefined {
  const v = (req.body ?? {})[field];
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw new DomainError(422, `Field "${field}" must be a number.`);
  return n;
}

export function query(req: Request, field: string): string | undefined {
  const v = req.query[field];
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** Never send password hashes to clients. */
export function publicUser(u: User) {
  const { passwordHash: _hidden, ...rest } = u;
  return rest;
}
