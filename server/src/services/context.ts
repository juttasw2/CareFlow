import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { AlarmPriority } from "../../../shared/types";
import type { Store } from "../data/store";
import type { Id, Ward } from "../model";

/**
 * Time source of the domain. The demo mode can set, stop and move the clock (presentation mode);
 * tests use a manual clock so the 10-minute escalation and shift rules are deterministic.
 */
export interface Clock {
  now(): Date;
}

/** Real time plus an offset (the offset is 0 unless the demo mode moves the story clock). */
export class SystemClock implements Clock {
  private offsetMs = 0;
  private frozen: Date | null = null;
  constructor(private readonly realNow: () => number = Date.now) {}
  now(): Date {
    return new Date(this.frozen ? this.frozen.getTime() : this.realNow() + this.offsetMs);
  }
  setNow(t: Date) {
    this.frozen = null;
    this.offsetMs = t.getTime() - this.realNow();
  }
  /** Stops the clock at t (used while the demo replays a night step by step). */
  freezeAt(t: Date) {
    this.frozen = new Date(t);
  }
  advance(ms: number) {
    if (this.frozen) this.frozen = new Date(this.frozen.getTime() + ms);
    else this.offsetMs += ms;
  }
  setOffset(ms: number) {
    this.frozen = null;
    this.offsetMs = ms;
  }
  get offset() {
    return this.offsetMs;
  }
  get isFrozen() {
    return this.frozen !== null;
  }
}

export class ManualClock implements Clock {
  constructor(public current: Date) {}
  now(): Date {
    return new Date(this.current);
  }
  set(t: Date) {
    this.current = new Date(t);
  }
  advanceSeconds(s: number) {
    this.current = new Date(this.current.getTime() + s * 1000);
  }
  advanceMinutes(m: number) {
    this.advanceSeconds(m * 60);
  }
}

/** Events published by the services; the push channel forwards them to open dashboards. */
export interface DomainEvents {
  changed: [topics: string[]];
  /** A session was signed out; its push connections are closed. */
  signedOut: [sessionId: string];
  /** An account was changed by an administrator (e.g. deactivated). */
  accountChanged: [userId: Id];
  alarm: [event: { kind: "raised" | "escalated" | "priority" | "recurred"; alarmId: Id; admissionId: Id; bed: number; priority: AlarmPriority }];
}

export class EventBus {
  private readonly ee = new EventEmitter();
  /** While muted (e.g. while the demo replays a night), no events reach the push channel. */
  muted = false;

  constructor() {
    this.ee.setMaxListeners(50);
  }

  on<K extends keyof DomainEvents>(event: K, listener: (...args: DomainEvents[K]) => void): () => void {
    const fn = listener as (...args: unknown[]) => void;
    this.ee.on(event, fn);
    return () => this.ee.off(event, fn);
  }

  emit<K extends keyof DomainEvents>(event: K, ...args: DomainEvents[K]): void {
    // Sign-outs and account changes are security events: they are never muted.
    if (!this.muted || event === "signedOut" || event === "accountChanged") this.ee.emit(event, ...args);
  }
}

export interface ServiceContext {
  store: Store;
  clock: Clock;
  events: EventBus;
  ward: () => Ward;
  newId: () => string;
}

export function createContext(store: Store, clock: Clock): ServiceContext {
  let cachedWard: Ward | undefined;
  const events = new EventBus();
  return {
    store,
    clock,
    events,
    ward: () => {
      if (!cachedWard) cachedWard = store.wards.first();
      if (!cachedWard) throw new Error("No ward configured");
      return cachedWard;
    },
    newId: () => randomUUID(),
  };
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export const iso = (d: Date | number) => new Date(d).toISOString();
export const addMs = (t: string | Date, ms: number) => new Date(new Date(t).getTime() + ms).toISOString();
