import bcrypt from "bcryptjs";
import { DomainError, type User } from "../model/domain";
import type { DataAccess } from "../data/data-access";
import { AccessControlService } from "./access-control";
import { AuditService } from "./audit-service";
import { createContext, type ServiceContext } from "./context";
import { DeviceService } from "./device-service";
import { EhrService } from "./ehr-service";
import { MonitoringService } from "./monitoring-service";
import { NotificationService } from "./notification-service";
import { PortalService } from "./portal-service";
import { SchedulingService } from "./scheduling-service";
import { TransferService } from "./transfer-service";

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 8);

/** C4-F1 Authenticate user (password step; the second factor is deferred, see traceability.md). */
export class AuthService {
  constructor(private readonly ctx: ServiceContext, private readonly audit: AuditService) {}

  login(username: string, password: string): User {
    const user = this.ctx.db.users.find((u) => u.username === String(username ?? "").trim().toLowerCase())[0];
    // Compare against a dummy hash for unknown users so response times do not reveal valid user names.
    const ok = bcrypt.compareSync(String(password ?? ""), user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new DomainError(401, "User name or password is wrong.");
    this.audit.log(user, "login", "session");
    return user;
  }
}

/** All application services, wired once per server instance (composition root). */
export interface Services {
  ctx: ServiceContext;
  audit: AuditService;
  access: AccessControlService;
  notifications: NotificationService;
  auth: AuthService;
  scheduling: SchedulingService;
  devices: DeviceService;
  monitoring: MonitoringService;
  ehr: EhrService;
  transfers: TransferService;
  portal: PortalService;
}

export function createServices(db: DataAccess, now?: () => Date): Services {
  const ctx = createContext(db, now);
  const audit = new AuditService(ctx);
  const notifications = new NotificationService(ctx);
  const access = new AccessControlService(ctx, audit);
  const devices = new DeviceService(ctx, audit, notifications);
  const monitoring = new MonitoringService(ctx, devices, notifications, audit);
  return {
    ctx, audit, access, notifications, devices, monitoring,
    auth: new AuthService(ctx, audit),
    scheduling: new SchedulingService(ctx, audit, notifications),
    ehr: new EhrService(ctx, access, audit, monitoring),
    transfers: new TransferService(ctx, access, devices, notifications, audit),
    portal: new PortalService(ctx, audit),
  };
}
