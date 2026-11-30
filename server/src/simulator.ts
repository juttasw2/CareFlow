import type { DeviceType, Id, VitalSign } from "./model/domain";
import type { Services } from "./services";
import type { DeviceMessage } from "./services/monitoring-service";

export type SimScenario = "normal" | "desaturation" | "tachycardia";

const BASELINE: Record<VitalSign, number> = { heartRate: 78, spo2: 96, systolicBp: 128, temperature: 36.9 };
const READS: Record<DeviceType, VitalSign[]> = {
  "bedside-monitor": ["heartRate", "spo2", "systolicBp"],
  "wearable-patch": ["heartRate", "temperature"],
  "infusion-pump": [],
};

/**
 * Simulates the ward device gateway (A1 architecture, Figure 5) for demos:
 * every paired device sends a reading every few seconds. A scenario can be set per
 * patient to provoke a threshold violation (scenario S3: SpO2 drop at 3 a.m.).
 * Real devices are out of scope for the prototype (see traceability.md).
 */
export class DeviceSimulator {
  private timer?: NodeJS.Timeout;
  private readonly scenarios = new Map<Id, SimScenario>();
  private tick = 0;

  constructor(private readonly services: Services, private readonly intervalMs = 5000) {}

  setScenario(patientId: Id, scenario: SimScenario): void {
    if (scenario === "normal") this.scenarios.delete(patientId);
    else this.scenarios.set(patientId, scenario);
  }

  scenarioOf(patientId: Id): SimScenario {
    return this.scenarios.get(patientId) ?? "normal";
  }

  start(): void {
    this.stop();
    this.emit();
    this.timer = setInterval(() => this.emit(), this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Builds one message per paired device and passes it to the monitoring service (in-process gateway). */
  emit(): void {
    this.tick++;
    const { db } = this.services.ctx;
    for (const p of db.pairings.find((x) => !x.end)) {
      const device = db.devices.get(p.deviceId);
      if (!device) continue;
      const scenario = this.scenarioOf(p.patientId);
      const readings = READS[device.type].map((v) => ({ vitalSign: v, value: this.value(v, scenario, p.patientId) }));
      if (!readings.length) continue;
      const msg: DeviceMessage = {
        serialNo: device.serialNo,
        batteryPercent: device.batteryPercent !== undefined ? Math.max(5, device.batteryPercent - (this.tick % 60 === 0 ? 1 : 0)) : undefined,
        readings,
      };
      this.services.monitoring.ingest(msg);
    }
  }

  private value(v: VitalSign, scenario: SimScenario, patientId: Id): number {
    const seed = [...patientId].reduce((s, c) => s + c.charCodeAt(0), 0);
    const wave = Math.sin((this.tick + seed) / 6);
    const noise = (Math.random() - 0.5);
    let base = BASELINE[v];
    if (scenario === "desaturation" && v === "spo2") base = 86;
    if (scenario === "desaturation" && v === "heartRate") base = 104;
    if (scenario === "tachycardia" && v === "heartRate") base = 148;
    const spread: Record<VitalSign, number> = { heartRate: 4, spo2: 1, systolicBp: 6, temperature: 0.15 };
    const value = base + wave * spread[v] + noise * spread[v];
    const rounded = v === "temperature" ? Math.round(value * 10) / 10 : Math.round(value);
    return v === "spo2" ? Math.min(100, rounded) : rounded;
  }
}
