import { Db } from "../data/db";
import { Store } from "../data/store";
import { AccessLogService } from "./access-log";
import { AdmissionService } from "./admissions";
import { AlarmService } from "./alarms";
import { AuthService } from "./auth";
import { createContext, type Clock, type ServiceContext } from "./context";
import { HandoverService } from "./handover";
import { MonitorService } from "./monitors";
import { ReportService } from "./report";
import { ScoringService } from "./scoring";
import { ShiftService } from "./shifts";
import { WardService } from "./ward";

/** One service per component of the A1 architecture (Table 3). */
export interface Services {
  ctx: ServiceContext;
  auth: AuthService;
  accessLog: AccessLogService;
  shifts: ShiftService;
  monitors: MonitorService;
  admissions: AdmissionService;
  scoring: ScoringService;
  alarms: AlarmService;
  ward: WardService;
  handover: HandoverService;
  report: ReportService;
  /** Background work of the escalation scheduler (A1 Table 3), run every 30 seconds. */
  tick(): void;
}

export function createServices(db: Db, clock: Clock): Services {
  const ctx = createContext(new Store(db), clock);
  let alarms: AlarmService | undefined;
  const shifts = new ShiftService(ctx, (doctorId, shiftKey) => alarms?.routeUnassigned(doctorId, shiftKey));
  alarms = new AlarmService(ctx, shifts);
  const scoring = new ScoringService(ctx, alarms);
  const handover = new HandoverService(ctx, shifts);
  const services: Services = {
    ctx,
    auth: new AuthService(ctx),
    accessLog: new AccessLogService(ctx),
    shifts,
    monitors: new MonitorService(ctx),
    admissions: new AdmissionService(ctx, scoring),
    scoring,
    alarms,
    ward: new WardService(ctx, shifts),
    handover,
    report: new ReportService(ctx, handover),
    tick() {
      ctx.store.tx(() => {
        scoring.recalculateStale();
        alarms!.escalateDue();
        handover.generateDue();
        handover.flagOverdue();
      });
    },
  };
  return services;
}

/** Interval of the scheduler; with it, escalations arrive between 10:00 and 10:30 minutes (C2-F4). */
export const TICK_SECONDS = 30;
