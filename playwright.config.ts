import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
// A fresh database for every run (the workers inherit the name); demo mode seeds the story for the scenario player.
process.env.CAREFLOW_E2E_DB ??= path.join(tmpdir(), `careflow-e2e-${Date.now()}.db`);
const DB = process.env.CAREFLOW_E2E_DB;

/**
 * End-to-end tests of scenarios S1 to S4: a real browser against the built web app.
 * `npm run test:e2e` builds the client first. Locally, PW_CHANNEL=chrome uses the installed Chrome.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    timezoneId: "Europe/Zurich",
    locale: "en-GB",
    channel: process.env.PW_CHANNEL || undefined,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: "node --import tsx server/src/server.ts",
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PORT: String(PORT), CAREFLOW_DB: DB, SESSION_SECRET: "e2e-secret" },
  },
});
