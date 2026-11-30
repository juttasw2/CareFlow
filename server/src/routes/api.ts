import { Router } from "express";
import { DomainError, Role, type AppointmentType, type ConsentType, type DeviceType, type RecordSection, type Urgency, type VitalSign } from "../model/domain";
import { currentUser, requireAuth, requireRole } from "../middleware/auth";
import type { Services } from "../services";
import type { DeviceSimulator, SimScenario } from "../simulator";
import { num, publicUser, query, str } from "./helpers";

const CLINICAL = [Role.Physician, Role.Nurse];
const STAFF = [Role.Physician, Role.Nurse, Role.Admin, Role.Engineer, Role.Dpo];

export interface ApiOptions {
  deviceGatewayKey: string;
  simulator?: DeviceSimulator;
}

/**
 * REST API of CareFlow (specs/design.md, section "API"). Routes are grouped by the
 * requirement categories C1-C4; each handler delegates to a service.
 */
export function createApiRouter(s: Services, opts: ApiOptions): Router {
  const api = Router();
  const auth = requireAuth(s);

  // ---------- C4-F1 Authentication ----------
  api.post("/auth/login", (req, res, next) => {
    const user = s.auth.login(str(req, "username"), str(req, "password"));
    // New session id after login prevents session fixation.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = user.id;
      res.json({ user: publicUser(user) });
    });
  });

  api.post("/auth/logout", (req, res) => {
    req.session.destroy(() => res.status(204).end());
  });

  api.get("/auth/me", auth, (req, res) => {
    const user = currentUser(req);
    const wards = s.ctx.db.wards.find((w) => user.departmentIds.includes(w.departmentId));
    res.json({ user: publicUser(user), wards, departments: s.ctx.db.departments.all() });
  });

  api.get("/notifications", auth, (req, res) => res.json(s.notifications.listFor(currentUser(req).id)));
  api.post("/notifications/:id/read", auth, (req, res) => {
    s.notifications.markRead(currentUser(req).id, req.params.id);
    res.status(204).end();
  });

  // ---------- C1 Patient administration and scheduling ----------
  api.get("/departments", auth, (_req, res) => res.json(s.ctx.db.departments.all()));
  api.get("/physicians", auth, (req, res) => {
    const dep = query(req, "departmentId");
    res.json(s.ctx.db.users.find((u) => u.role === Role.Physician && (!dep || u.departmentIds.includes(dep))).map((u) => ({ id: u.id, displayName: u.displayName, departmentIds: u.departmentIds })));
  });

  api.get("/slots", auth, (req, res) => {
    res.json(s.scheduling.searchSlots({
      departmentId: query(req, "departmentId"), physicianId: query(req, "physicianId"),
      from: query(req, "from"), to: query(req, "to"),
    }).map((slot) => ({ ...slot, physician: s.ctx.db.users.get(slot.physicianId)?.displayName })));
  });

  const appointmentView = (a: ReturnType<Services["scheduling"]["listAppointments"]>[number]) => ({
    ...a,
    physician: s.ctx.db.users.get(a.physicianId)?.displayName,
    department: s.ctx.db.departments.get(a.departmentId)?.name,
    patientName: s.ctx.db.patients.get(a.patientId)?.name,
  });

  api.get("/appointments", auth, (req, res) => res.json(s.scheduling.listAppointments(currentUser(req)).map(appointmentView)));
  api.post("/appointments", auth, (req, res) => {
    const a = s.scheduling.book(currentUser(req), {
      slotId: str(req, "slotId"), patientId: str(req, "patientId", false) || undefined,
      type: (str(req, "type", false) || "consultation") as AppointmentType, comment: str(req, "comment", false) || undefined,
    });
    res.status(201).json(appointmentView(a));
  });
  api.post("/appointments/:id/reschedule", auth, (req, res) => {
    res.json(appointmentView(s.scheduling.reschedule(currentUser(req), req.params.id, str(req, "slotId"))));
  });
  api.delete("/appointments/:id", auth, (req, res) => res.json(appointmentView(s.scheduling.cancel(currentUser(req), req.params.id))));

  api.get("/wards", auth, requireRole(...STAFF), (_req, res) => res.json(s.ctx.db.wards.all()));
  api.get("/wards/:id/beds", auth, requireRole(Role.Admin, ...CLINICAL), (req, res) => res.json(s.scheduling.wardBeds(req.params.id)));

  api.get("/operating-rooms", auth, requireRole(Role.Admin, Role.Physician), (_req, res) => res.json(s.ctx.db.operatingRooms.all()));
  api.get("/operations", auth, requireRole(Role.Admin, Role.Physician), (_req, res) => {
    res.json(s.scheduling.listOperations().map((o) => ({
      ...o,
      patientName: s.ctx.db.patients.get(o.patientId)?.name,
      surgeon: s.ctx.db.users.get(o.surgeonId)?.displayName,
      anaesthetist: s.ctx.db.users.get(o.anaesthetistId)?.displayName,
      room: o.roomId ? s.ctx.db.operatingRooms.get(o.roomId)?.name : undefined,
    })));
  });
  api.post("/operations", auth, (req, res) => {
    const equipment = (req.body?.requiredEquipment ?? []) as unknown;
    if (!Array.isArray(equipment) || equipment.some((e) => typeof e !== "string")) throw new DomainError(422, "requiredEquipment must be a list of text values.");
    res.status(201).json(s.scheduling.requestOperation(currentUser(req), {
      caseId: str(req, "caseId"), procedure: str(req, "procedure"), urgency: (str(req, "urgency", false) || "elective") as Urgency,
      durationMinutes: num(req, "durationMinutes") ?? 0, requiredEquipment: equipment as string[],
      surgeonId: str(req, "surgeonId"), anaesthetistId: str(req, "anaesthetistId"),
    }));
  });
  api.get("/operations/:id/proposals", auth, requireRole(Role.Admin), (req, res) => res.json(s.scheduling.proposeOrSlots(req.params.id)));
  api.post("/operations/:id/schedule", auth, (req, res) => {
    res.json(s.scheduling.scheduleOperation(currentUser(req), req.params.id, str(req, "roomId"), str(req, "start")));
  });

  // ---------- C2 Smart medical equipment and patient monitoring ----------
  api.get("/devices", auth, requireRole(Role.Engineer, ...CLINICAL), (_req, res) => res.json(s.devices.statusList()));
  api.post("/devices", auth, (req, res) => {
    res.status(201).json(s.devices.register(currentUser(req), {
      serialNo: str(req, "serialNo"), type: str(req, "type") as DeviceType, manufacturer: str(req, "manufacturer"),
      location: str(req, "location"), networkId: str(req, "networkId"), calibrationDue: str(req, "calibrationDue"),
    }));
  });
  api.post("/devices/:id/pair", auth, (req, res) => {
    res.status(201).json(s.devices.pair(currentUser(req), req.params.id, str(req, "patientId"), str(req, "bedId", false) || undefined));
  });
  api.post("/devices/:id/unpair", auth, requireRole(...CLINICAL), (req, res) => {
    s.devices.unpair(req.params.id, currentUser(req));
    res.status(204).end();
  });

  // Device gateway endpoint: authenticated with a gateway key instead of a user session.
  api.post("/device-data", (req, res) => {
    if (req.get("x-device-key") !== opts.deviceGatewayKey) throw new DomainError(401, "Invalid device gateway key.");
    const body = req.body ?? {};
    if (typeof body.serialNo !== "string" || !Array.isArray(body.readings)) throw new DomainError(422, "serialNo and readings are required.");
    const result = s.monitoring.ingest(body);
    res.status(202).json({ stored: result.stored, rejected: result.rejected, alarmsRaised: result.alarmsRaised.map((a) => a.id) });
  });

  api.get("/wards/:id/dashboard", auth, requireRole(...CLINICAL), (req, res) => {
    const user = currentUser(req);
    const ward = s.ctx.db.wards.get(req.params.id);
    if (!ward) throw new DomainError(404, "Ward not found.");
    if (!user.departmentIds.includes(ward.departmentId)) throw new DomainError(403, "This is not your ward.");
    res.json(s.monitoring.dashboard(req.params.id));
  });
  api.get("/alarms", auth, requireRole(...CLINICAL), (req, res) => res.json(s.monitoring.openAlarms(query(req, "wardId"))));
  api.post("/alarms/:id/acknowledge", auth, (req, res) => res.json(s.monitoring.acknowledge(currentUser(req), req.params.id)));

  api.get("/patients/:id/thresholds", auth, requireRole(...CLINICAL), (req, res) => {
    s.access.requireRecordAccess(currentUser(req), req.params.id);
    res.json(s.monitoring.thresholdsFor(req.params.id));
  });
  api.put("/patients/:id/thresholds", auth, (req, res) => {
    s.access.requireRecordAccess(currentUser(req), req.params.id);
    res.json(s.monitoring.setThreshold(currentUser(req), {
      patientId: req.params.id, vitalSign: str(req, "vitalSign") as VitalSign,
      min: num(req, "min"), max: num(req, "max"), delaySeconds: num(req, "delaySeconds") ?? 30,
    }));
  });

  api.post("/simulator/scenario", auth, requireRole(...CLINICAL, Role.Engineer), (req, res) => {
    if (!opts.simulator) throw new DomainError(404, "The device simulator is not running.");
    const scenario = str(req, "scenario") as SimScenario;
    if (!["normal", "desaturation", "tachycardia"].includes(scenario)) throw new DomainError(422, "Unknown scenario.");
    opts.simulator.setScenario(str(req, "patientId"), scenario);
    res.json({ ok: true });
  });

  // ---------- C3 Clinical records, communication and transfers ----------
  api.get("/patients", auth, (req, res) => res.json(s.ehr.listPatients(currentUser(req))));
  api.get("/patients/:id", auth, (req, res) => res.json(s.ehr.getRecord(currentUser(req), req.params.id)));
  api.post("/patients/:id/notes", auth, (req, res) => {
    res.status(201).json(s.ehr.addNote(currentUser(req), req.params.id, (str(req, "section", false) || "general") as RecordSection, str(req, "text")));
  });
  api.post("/patients/:id/orders", auth, (req, res) => res.status(201).json(s.ehr.addOrder(currentUser(req), req.params.id, str(req, "description"))));

  api.get("/transfers", auth, requireRole(Role.Admin, ...CLINICAL), (req, res) => res.json(s.transfers.list(currentUser(req))));
  api.post("/transfers", auth, (req, res) => {
    res.status(201).json(s.transfers.request(currentUser(req), {
      patientId: str(req, "patientId"), toDepartmentId: str(req, "toDepartmentId"), reason: str(req, "reason"),
      urgency: (str(req, "urgency", false) || "urgent") as Urgency,
    }));
  });
  api.post("/transfers/:id/accept", auth, (req, res) => res.json(s.transfers.accept(currentUser(req), req.params.id, str(req, "bedId"))));
  api.post("/transfers/:id/reject", auth, (req, res) => res.json(s.transfers.reject(currentUser(req), req.params.id, str(req, "reason"))));
  api.post("/transfers/:id/depart", auth, (req, res) => res.json(s.transfers.depart(currentUser(req), req.params.id)));
  api.post("/transfers/:id/arrive", auth, (req, res) => res.json(s.transfers.arrive(currentUser(req), req.params.id)));
  api.post("/transfers/:id/cancel", auth, (req, res) => res.json(s.transfers.cancel(currentUser(req), req.params.id)));
  api.get("/transfers/:id/summary", auth, (req, res) => res.json(s.transfers.summary(currentUser(req), req.params.id)));

  // ---------- C4 Security, privacy and consent ----------
  api.post("/patients/:id/emergency-access", auth, (req, res) => {
    const grant = s.access.breakTheGlass(currentUser(req), req.params.id, str(req, "reason"), (id, t, b) => s.notifications.notify(id, t, b));
    res.status(201).json(grant);
  });
  api.get("/me/consents", auth, (req, res) => res.json(s.portal.consents(currentUser(req))));
  api.post("/me/consents", auth, (req, res) => {
    if (typeof req.body?.granted !== "boolean") throw new DomainError(422, "Field \"granted\" must be true or false.");
    res.status(201).json(s.portal.changeConsent(currentUser(req), {
      type: str(req, "type") as ConsentType, granted: req.body.granted, section: (str(req, "section", false) || undefined) as RecordSection | undefined,
    }));
  });
  api.get("/me/access-log", auth, (req, res) => res.json(s.portal.accessLog(currentUser(req))));
  api.get("/me/export", auth, (req, res) => {
    res.setHeader("Content-Disposition", "attachment; filename=careflow-export.json");
    res.json(s.portal.export(currentUser(req)));
  });

  api.get("/audit", auth, requireRole(Role.Dpo), (req, res) => {
    const entries = s.audit.query({ userId: query(req, "userId"), patientId: query(req, "patientId"), action: query(req, "action") as never });
    res.json(entries.slice(0, 500).map((e) => ({
      ...e, user: s.ctx.db.users.get(e.userId)?.displayName, patientName: e.patientId ? s.ctx.db.patients.get(e.patientId)?.name : undefined,
    })));
  });
  api.get("/audit/verify", auth, requireRole(Role.Dpo), (_req, res) => res.json(s.audit.verify()));
  api.get("/audit/report", auth, requireRole(Role.Dpo), (_req, res) => {
    const r = s.audit.unusualAccessReport();
    res.json({
      breakTheGlass: r.breakTheGlass.map((e) => ({ ...e, user: s.ctx.db.users.get(e.userId)?.displayName, patientName: e.patientId ? s.ctx.db.patients.get(e.patientId)?.name : undefined })),
      bulkAccess: r.bulkAccess.map((b) => ({ ...b, user: s.ctx.db.users.get(b.userId)?.displayName })),
    });
  });

  return api;
}
