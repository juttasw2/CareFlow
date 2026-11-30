import { DomainError, Role, type DevicePairing, type DeviceType, type Id, type MedicalDevice, type User } from "../model/domain";
import type { AuditService } from "./audit-service";
import { HOUR, type ServiceContext } from "./context";
import type { NotificationService } from "./notification-service";

export interface DeviceRegistration {
  serialNo: string;
  type: DeviceType;
  manufacturer: string;
  location: string;
  networkId: string;
  calibrationDue: string;
}

export interface DeviceStatusView extends MedicalDevice {
  connection: "online" | "offline" | "never-seen";
  calibrationState: "ok" | "due-soon" | "overdue";
  pairedPatientId?: Id;
  pairedPatientName?: string;
}

const DEVICE_TYPES: DeviceType[] = ["bedside-monitor", "wearable-patch", "infusion-pump"];
const OFFLINE_AFTER_MS = 60_000;
const CALIBRATION_WARNING_DAYS = 14;
const LOW_BATTERY_PERCENT = 20;

/** C2-F1 Register device, C2-F2 Pair device with patient, C2-F6 Monitor device status. */
export class DeviceService {
  private readonly warned = new Set<string>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  register(user: User, reg: DeviceRegistration): MedicalDevice {
    if (user.role !== Role.Engineer) throw new DomainError(403, "Only biomedical engineers can register devices.");
    const missing = (["serialNo", "manufacturer", "location", "networkId", "calibrationDue"] as const).filter((k) => !reg[k]?.trim());
    if (missing.length) throw new DomainError(422, `Missing fields: ${missing.join(", ")}`);
    if (!DEVICE_TYPES.includes(reg.type)) throw new DomainError(422, "Unknown device type.");
    if (Number.isNaN(Date.parse(reg.calibrationDue))) throw new DomainError(422, "Calibration due date is invalid.");
    if (this.ctx.db.devices.find((d) => d.serialNo === reg.serialNo.trim()).length) throw new DomainError(409, "A device with this serial number exists.");
    return this.ctx.db.devices.insert({
      id: this.ctx.newId(), serialNo: reg.serialNo.trim(), type: reg.type, manufacturer: reg.manufacturer.trim(),
      location: reg.location.trim(), networkId: reg.networkId.trim(), calibrationDue: reg.calibrationDue, status: "available",
    });
  }

  activePairing(deviceId: Id): DevicePairing | undefined {
    return this.ctx.db.pairings.find((p) => p.deviceId === deviceId && !p.end)[0];
  }

  private calibrationState(d: MedicalDevice): DeviceStatusView["calibrationState"] {
    const daysLeft = (new Date(d.calibrationDue).getTime() - this.ctx.now().getTime()) / (24 * HOUR);
    return daysLeft < 0 ? "overdue" : daysLeft <= CALIBRATION_WARNING_DAYS ? "due-soon" : "ok";
  }

  /**
   * C2-F2 Pair a device with a patient (and bed).
   * Rules: one patient per device; only available devices with valid calibration.
   */
  pair(user: User, deviceId: Id, patientId: Id, bedId?: Id): DevicePairing {
    if (user.role !== Role.Nurse && user.role !== Role.Physician) throw new DomainError(403, "Only clinical staff can pair devices.");
    const device = this.ctx.db.devices.get(deviceId);
    if (!device) throw new DomainError(404, "Device not found.");
    if (!this.ctx.db.patients.get(patientId)) throw new DomainError(404, "Patient not found.");
    if (this.activePairing(deviceId) || device.status === "paired") throw new DomainError(409, "Device is already paired with a patient.");
    if (device.status !== "available") throw new DomainError(409, `Device is not available (status: ${device.status}).`);
    if (this.calibrationState(device) === "overdue") throw new DomainError(409, "Device calibration is overdue. Contact medical technology.");
    const pairing = this.ctx.db.pairings.insert({
      id: this.ctx.newId(), deviceId, patientId, bedId, start: this.ctx.now().toISOString(),
    });
    this.ctx.db.devices.update({ ...device, status: "paired" });
    this.audit.log(user, "write", `device-pairing:${device.serialNo}`, patientId);
    return pairing;
  }

  unpair(deviceId: Id, by?: User): void {
    const p = this.activePairing(deviceId);
    if (!p) throw new DomainError(404, "Device is not paired.");
    this.ctx.db.pairings.update({ ...p, end: this.ctx.now().toISOString() });
    const device = this.ctx.db.devices.get(deviceId)!;
    this.ctx.db.devices.update({ ...device, status: "available" });
    if (by) this.audit.log(by, "write", `device-unpairing:${device.serialNo}`, p.patientId);
  }

  /** Unpairs every device of a patient (discharge or transfer, C3-F2 step 4). */
  unpairAllForPatient(patientId: Id, by: User): string[] {
    const serials: string[] = [];
    for (const p of this.ctx.db.pairings.find((x) => x.patientId === patientId && !x.end)) {
      this.unpair(p.deviceId, by);
      serials.push(this.ctx.db.devices.get(p.deviceId)!.serialNo);
    }
    return serials;
  }

  /** C2-F6 Device status list: connection, battery, calibration. */
  statusList(): DeviceStatusView[] {
    const now = this.ctx.now().getTime();
    return this.ctx.db.devices.all().map((d): DeviceStatusView => {
      const p = this.activePairing(d.id);
      return {
        ...d,
        connection: !d.lastSeen ? "never-seen" : now - new Date(d.lastSeen).getTime() > OFFLINE_AFTER_MS ? "offline" : "online",
        calibrationState: this.calibrationState(d),
        pairedPatientId: p?.patientId,
        pairedPatientName: p ? this.ctx.db.patients.get(p.patientId)?.name : undefined,
      };
    }).sort((a, b) => a.serialNo.localeCompare(b.serialNo));
  }

  /** Notifies engineers 14 days before calibration is due, on low battery and on disconnection (each once). */
  checkMaintenance(): number {
    let sent = 0;
    for (const d of this.statusList()) {
      const issues: [string, string][] = [];
      if (d.calibrationState !== "ok") issues.push([`cal:${d.id}`, `Calibration ${d.calibrationState === "overdue" ? "overdue" : "due within 14 days"} (${d.calibrationDue})`]);
      if (d.batteryPercent !== undefined && d.batteryPercent < LOW_BATTERY_PERCENT) issues.push([`bat:${d.id}`, `Battery low (${d.batteryPercent} %)`]);
      if (d.status === "paired" && d.connection === "offline") issues.push([`off:${d.id}:${d.lastSeen}`, "Paired device is offline"]);
      for (const [key, text] of issues) {
        if (this.warned.has(key)) continue;
        this.warned.add(key);
        for (const e of this.ctx.db.users.find((u) => u.role === Role.Engineer)) {
          this.notifications.notify(e.id, `Device ${d.serialNo}`, `${text} - ${d.location}`);
          sent++;
        }
      }
    }
    return sent;
  }
}
