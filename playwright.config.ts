import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/** End-to-end tests: real browser against a freshly seeded server (simulator off for deterministic data). */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx server/src/server.ts",
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), SIMULATOR: "off", DEVICE_GATEWAY_KEY: "e2e-key", SESSION_SECRET: "e2e-secret" },
  },
});
