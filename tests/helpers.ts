import path from "node:path";
import request from "supertest";
import { createApp } from "../server/src/app";
import { createInMemoryDataAccess } from "../server/src/data/in-memory";
import { DEMO_PASSWORD, seed } from "../server/src/data/seed";
import { createServices, type Services } from "../server/src/services";

/** Monday 30 Nov 2026, 08:00 UTC - a fixed "now" so date rules are deterministic. */
export const T0 = new Date("2026-11-30T08:00:00.000Z");
export const DEVICE_KEY = "test-device-key";

export class TestClock {
  constructor(public current: Date = new Date(T0)) {}
  now = () => new Date(this.current);
  advanceSeconds(s: number) { this.current = new Date(this.current.getTime() + s * 1000); }
  advanceHours(h: number) { this.advanceSeconds(h * 3600); }
}

export interface TestEnv {
  clock: TestClock;
  services: Services;
  app: ReturnType<typeof createApp>;
}

/** Fresh seeded hospital with a controllable clock. */
export function createTestEnv(clock = new TestClock()): TestEnv {
  const db = createInMemoryDataAccess();
  seed(db, clock.now());
  const services = createServices(db, clock.now);
  const app = createApp({
    services, sessionSecret: "test-secret", deviceGatewayKey: DEVICE_KEY,
    publicDir: path.resolve(__dirname, "../client/public"),
  });
  return { clock, services, app };
}

export function user(env: TestEnv, username: string) {
  const u = env.services.ctx.db.users.find((x) => x.username === username)[0];
  if (!u) throw new Error(`No seeded user ${username}`);
  return u;
}

/** Logged-in HTTP agent (keeps the session cookie). */
export async function loginAgent(env: TestEnv, username: string) {
  const agent = request.agent(env.app);
  const res = await agent.post("/api/auth/login").send({ username, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`Login failed for ${username}: ${res.status}`);
  return agent;
}

export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}
