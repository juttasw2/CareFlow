import { randomBytes } from "node:crypto";
import { createApp } from "./app";
import { createInMemoryDataAccess } from "./data/in-memory";
import { seed } from "./data/seed";
import { createServices } from "./services";
import { DeviceSimulator } from "./simulator";

/**
 * Entry point: wires data tier, services, background jobs and the web server.
 * Configuration through environment variables (see README).
 */
const PORT = Number(process.env.PORT ?? 3000);
const SESSION_SECRET = process.env.SESSION_SECRET ?? randomBytes(32).toString("hex");
const DEVICE_GATEWAY_KEY = process.env.DEVICE_GATEWAY_KEY ?? "dev-gateway-key";
const SIMULATOR = process.env.SIMULATOR !== "off";

const db = createInMemoryDataAccess();
seed(db);
const services = createServices(db);
const simulator = SIMULATOR ? new DeviceSimulator(services) : undefined;

const app = createApp({
  services, simulator,
  sessionSecret: SESSION_SECRET,
  deviceGatewayKey: DEVICE_GATEWAY_KEY,
  secureCookies: process.env.SECURE_COOKIES === "true",
});

// Background jobs: alarm escalation (C2-F5), reminders (C3-F3), device maintenance (C2-F6).
const sentReminders = new Set<string>();
setInterval(() => services.monitoring.escalate(), 5_000).unref();
setInterval(() => {
  services.scheduling.sendDueReminders(sentReminders);
  services.devices.checkMaintenance();
}, 60_000).unref();
services.devices.checkMaintenance();

simulator?.start();

app.listen(PORT, () => {
  console.log(`CareFlow running on http://localhost:${PORT}`);
  console.log(`Demo password for all users: careflow   (device simulator: ${SIMULATOR ? "on" : "off"})`);
});
