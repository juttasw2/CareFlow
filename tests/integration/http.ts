import request from "supertest";
import { createApp, type CareFlowApp } from "../../server/src/http/app";
import { PASSWORD, T0, USERS, world, type World } from "../helpers";

export interface Http extends World {
  http: CareFlowApp;
  /** Real time seen by the idle timeout; tests move it with `idle`. */
  idle: (minutes: number) => void;
  /** A signed-in agent (cookie jar) for a user name. */
  login: (username: string) => Promise<request.Agent>;
}

/** The web server on an in-memory database, without the Vite client and without a TCP port. */
export function httpWorld(start: Date = T0): Http {
  const w = world(start);
  let real = Date.parse("2026-12-07T00:00:00Z");
  const http = createApp({ services: w.services, sessionSecret: "test-secret", clientDir: null, realNow: () => real });
  return {
    ...w,
    http,
    idle: (minutes) => { real += minutes * 60_000; },
    login: async (username) => {
      const agent = request.agent(http.app);
      const res = await agent.post("/api/auth/login").send({ username, password: PASSWORD });
      if (res.status !== 200) throw new Error(`login ${username}: ${res.status} ${JSON.stringify(res.body)}`);
      return agent;
    },
  };
}

export const usernameOf = (role: string) => USERS.find((u) => u.role === role)!.username;
