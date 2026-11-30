import { randomUUID } from "node:crypto";
import type { DataAccess } from "../data/data-access";

/**
 * Dependencies shared by all services. The clock is injectable so that
 * time-based rules (24 h cancellation, alarm delay and escalation) can be tested
 * deterministically.
 */
export interface ServiceContext {
  db: DataAccess;
  now: () => Date;
  newId: () => string;
}

export function createContext(db: DataAccess, now: () => Date = () => new Date()): ServiceContext {
  return { db, now, newId: () => randomUUID() };
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export function minutesBetween(a: Date | string, b: Date | string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / MINUTE;
}

export function overlaps(startA: Date, minutesA: number, startB: Date, minutesB: number): boolean {
  const endA = startA.getTime() + minutesA * MINUTE;
  const endB = startB.getTime() + minutesB * MINUTE;
  return startA.getTime() < endB && startB.getTime() < endA;
}
