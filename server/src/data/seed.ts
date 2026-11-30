import bcrypt from "bcryptjs";
import { Role, type Slot, type User } from "../model/domain";
import type { DataAccess } from "./data-access";

/** Password of every demo account. Demo data only - never use in production. */
export const DEMO_PASSWORD = "careflow";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Seeds the demo hospital with the personas and scenarios of the A1 specification
 * (section 2): Anna Keller (patient), Dr. Lukas Meier (cardiologist), Sarah Rossi (nurse),
 * Marco Bianchi (scheduling office), Julia Weber (biomedical engineer), Dr. Thomas Frei (DPO).
 */
export function seed(db: DataAccess, now: Date = new Date()): void {
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 8);
  const iso = (d: Date) => d.toISOString();
  const daysFromNow = (n: number) => new Date(now.getTime() + n * DAY);
  const dateOnly = (d: Date) => iso(d).slice(0, 10);

  // Organisation
  for (const d of [
    { id: "dep-cardio", name: "Cardiology", specialty: "cardiology" },
    { id: "dep-ed", name: "Emergency Department", specialty: "emergency" },
    { id: "dep-anaes", name: "Anaesthesia", specialty: "anaesthesia" },
    { id: "dep-psych", name: "Psychiatry", specialty: "psychiatry" },
  ]) db.departments.insert(d);
  db.wards.insert({ id: "ward-cardio-a", departmentId: "dep-cardio", name: "Cardiology Ward A" });
  db.wards.insert({ id: "ward-ed", departmentId: "dep-ed", name: "Emergency Unit" });
  for (const n of [10, 11, 12, 13, 14, 15]) db.beds.insert({ id: `bed-c${n}`, wardId: "ward-cardio-a", number: String(n), status: "free" });
  for (const n of [1, 2, 3, 4]) db.beds.insert({ id: `bed-e${n}`, wardId: "ward-ed", number: `E${n}`, status: "free" });
  db.operatingRooms.insert({ id: "or-1", name: "OR 1", equipment: ["cardiac-monitor", "c-arm-x-ray"] });
  db.operatingRooms.insert({ id: "or-2", name: "OR 2", equipment: ["cardiac-monitor"] });

  // Users
  const users: Omit<User, "passwordHash">[] = [
    { id: "u-meier", username: "lukas.meier", displayName: "Dr. Lukas Meier", role: Role.Physician, departmentIds: ["dep-cardio"] },
    { id: "u-rossi", username: "sarah.rossi", displayName: "Sarah Rossi", role: Role.Nurse, departmentIds: ["dep-cardio"] },
    { id: "u-schmid", username: "eva.schmid", displayName: "Dr. Eva Schmid", role: Role.Physician, departmentIds: ["dep-ed"] },
    { id: "u-huber", username: "nina.huber", displayName: "Nina Huber", role: Role.Nurse, departmentIds: ["dep-ed"] },
    { id: "u-roth", username: "paul.roth", displayName: "Dr. Paul Roth", role: Role.Physician, departmentIds: ["dep-anaes"] },
    { id: "u-fischer", username: "lea.fischer", displayName: "Lea Fischer", role: Role.Nurse, departmentIds: ["dep-psych"] },
    { id: "u-bianchi", username: "marco.bianchi", displayName: "Marco Bianchi", role: Role.Admin, departmentIds: [] },
    { id: "u-weber", username: "julia.weber", displayName: "Julia Weber", role: Role.Engineer, departmentIds: [] },
    { id: "u-frei", username: "thomas.frei", displayName: "Dr. Thomas Frei", role: Role.Dpo, departmentIds: [] },
    { id: "u-anna", username: "anna.keller", displayName: "Anna Keller", role: Role.Patient, departmentIds: [], patientId: "p-anna" },
  ];
  for (const u of users) db.users.insert({ ...u, passwordHash: hash });

  // Patients and cases
  db.patients.insert({ id: "p-anna", name: "Anna Keller", dateOfBirth: "1958-03-14", ahvNumber: "756.1234.5678.97", insurance: "CSS", allergies: ["Penicillin"], activeMedication: ["Sacubitril/Valsartan 49/51 mg", "Bisoprolol 5 mg"], mainDiagnosis: "Chronic heart failure (HFrEF)" });
  db.patients.insert({ id: "p-peter", name: "Peter Graf", dateOfBirth: "1949-11-02", ahvNumber: "756.2345.6789.01", insurance: "Helsana", allergies: [], activeMedication: ["Furosemide 40 mg i.v.", "Ramipril 5 mg"], mainDiagnosis: "Acute decompensated heart failure" });
  db.patients.insert({ id: "p-maria", name: "Maria Lopez", dateOfBirth: "1971-06-23", ahvNumber: "756.3456.7890.12", insurance: "Swica", allergies: ["Iodinated contrast"], activeMedication: ["Aspirin 100 mg", "Heparin infusion"], mainDiagnosis: "Suspected NSTEMI" });
  db.patients.insert({ id: "p-jonas", name: "Jonas Brunner", dateOfBirth: "1985-01-30", ahvNumber: "756.4567.8901.23", insurance: "Sanitas", allergies: [], activeMedication: ["Amiodarone 200 mg"], mainDiagnosis: "Atrial fibrillation with rapid ventricular response" });

  db.cases.insert({ id: "case-anna", patientId: "p-anna", type: "outpatient", departmentId: "dep-cardio", responsiblePhysicianId: "u-meier", admissionDate: dateOnly(daysFromNow(-90)) });
  db.cases.insert({ id: "case-peter", patientId: "p-peter", type: "inpatient", departmentId: "dep-cardio", responsiblePhysicianId: "u-meier", bedId: "bed-c12", admissionDate: dateOnly(daysFromNow(-2)) });
  db.cases.insert({ id: "case-maria", patientId: "p-maria", type: "inpatient", departmentId: "dep-ed", responsiblePhysicianId: "u-schmid", bedId: "bed-e2", admissionDate: dateOnly(now) });
  db.cases.insert({ id: "case-jonas", patientId: "p-jonas", type: "inpatient", departmentId: "dep-cardio", responsiblePhysicianId: "u-meier", bedId: "bed-c14", admissionDate: dateOnly(daysFromNow(-1)) });
  for (const [bed, c] of [["bed-c12", "case-peter"], ["bed-e2", "case-maria"], ["bed-c14", "case-jonas"]] as const) {
    db.beds.update({ ...db.beds.get(bed)!, status: "occupied", caseId: c });
  }
  db.beds.update({ ...db.beds.get("bed-c15")!, status: "blocked" });

  db.notes.insert({ id: "n-1", patientId: "p-anna", authorId: "u-meier", section: "cardiology", text: "NYHA II, stable on current therapy. Follow-up in 3 months with echocardiography.", createdAt: iso(daysFromNow(-90)) });
  db.notes.insert({ id: "n-2", patientId: "p-anna", authorId: "u-meier", section: "psychiatry", text: "History of depressive episode (2019), treated; no current medication.", createdAt: iso(daysFromNow(-90)) });
  db.notes.insert({ id: "n-3", patientId: "p-peter", authorId: "u-meier", section: "cardiology", text: "Admitted with dyspnoea and leg oedema. i.v. diuretics started. Monitor SpO2 closely.", createdAt: iso(daysFromNow(-2)) });
  db.notes.insert({ id: "n-4", patientId: "p-maria", authorId: "u-schmid", section: "general", text: "Chest pain since 4 h, troponin elevated. Cardiology consult requested.", createdAt: iso(now) });
  db.orders.insert({ id: "o-1", patientId: "p-peter", description: "Echocardiography", status: "open", createdAt: iso(daysFromNow(-1)) });
  db.orders.insert({ id: "o-2", patientId: "p-maria", description: "Repeat troponin in 3 h", status: "open", createdAt: iso(now) });

  // Anna restricted her psychiatric history (scenario S5).
  db.consents.insert({ id: "c-1", patientId: "p-anna", type: "restrict-section", section: "psychiatry", granted: true, validFrom: iso(daysFromNow(-30)), changedBy: "u-anna", version: 1 });
  db.consents.insert({ id: "c-2", patientId: "p-anna", type: "share-with-gp", granted: true, validFrom: iso(daysFromNow(-30)), changedBy: "u-anna", version: 2 });

  // Patient-specific threshold (scenario S3).
  db.thresholds.insert({ id: "p-peter:spo2", patientId: "p-peter", vitalSign: "spo2", min: 92, delaySeconds: 30 });

  // Smart devices (scenario S3)
  const devices = [
    { id: "dev-mon-1001", serialNo: "MON-1001", type: "bedside-monitor", location: "Cardiology Ward A, bed 12", cal: 120, battery: undefined },
    { id: "dev-patch-2001", serialNo: "PATCH-2001", type: "wearable-patch", location: "Cardiology Ward A, bed 12", cal: 200, battery: 18 },
    { id: "dev-mon-1005", serialNo: "MON-1005", type: "bedside-monitor", location: "Cardiology Ward A, bed 14", cal: 90, battery: undefined },
    { id: "dev-mon-1002", serialNo: "MON-1002", type: "bedside-monitor", location: "Emergency Unit, bed E2", cal: 60, battery: undefined },
    { id: "dev-mon-1003", serialNo: "MON-1003", type: "bedside-monitor", location: "Cardiology device pool", cal: 150, battery: undefined },
    { id: "dev-mon-1004", serialNo: "MON-1004", type: "bedside-monitor", location: "Cardiology device pool", cal: -3, battery: undefined },
    { id: "dev-patch-2002", serialNo: "PATCH-2002", type: "wearable-patch", location: "Cardiology device pool", cal: 10, battery: 95 },
    { id: "dev-pump-3001", serialNo: "PUMP-3001", type: "infusion-pump", location: "Emergency Unit", cal: 300, battery: 80 },
  ] as const;
  for (const d of devices) {
    db.devices.insert({ id: d.id, serialNo: d.serialNo, type: d.type, manufacturer: d.type === "infusion-pump" ? "B. Braun" : "Philips", location: d.location, networkId: `net-${d.serialNo.toLowerCase()}`, calibrationDue: dateOnly(daysFromNow(d.cal)), status: "available", batteryPercent: d.battery });
  }
  for (const [dev, patient, bed] of [["dev-mon-1001", "p-peter", "bed-c12"], ["dev-patch-2001", "p-peter", "bed-c12"], ["dev-mon-1005", "p-jonas", "bed-c14"], ["dev-mon-1002", "p-maria", "bed-e2"]] as const) {
    db.pairings.insert({ id: `pair-${dev}`, deviceId: dev, patientId: patient, bedId: bed, start: iso(daysFromNow(-1)) });
    db.devices.update({ ...db.devices.get(dev)!, status: "paired" });
  }

  // Consultation slots: Dr. Meier, weekdays 09:00-11:30, next 21 days (C1-F2)
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  let slotNo = 0;
  for (let d = 1; d <= 21; d++) {
    const day = new Date(start.getTime() + d * DAY);
    if (day.getDay() === 0 || day.getDay() === 6) continue;
    for (const [h, m] of [[9, 0], [9, 30], [10, 0], [10, 30], [11, 0], [11, 30]]) {
      const t = new Date(day);
      t.setHours(h, m, 0, 0);
      const slot: Slot = { id: `slot-${++slotNo}`, physicianId: "u-meier", departmentId: "dep-cardio", room: m === 0 ? "C-201" : "C-203", start: iso(t), durationMinutes: 30 };
      db.slots.insert(slot);
    }
  }
  // Anna already holds one follow-up appointment (the 4th slot).
  const first = db.slots.get("slot-4")!;
  db.appointments.insert({ id: "appt-1", slotId: first.id, patientId: "p-anna", physicianId: first.physicianId, departmentId: first.departmentId, room: first.room, start: first.start, durationMinutes: 30, type: "follow-up", status: "booked", bookedBy: "u-bianchi" });

  // An open operation request (scenario S2)
  db.operations.insert({ id: "op-1", caseId: "case-jonas", patientId: "p-jonas", procedure: "Pacemaker implantation", urgency: "elective", durationMinutes: 90, requiredEquipment: ["c-arm-x-ray"], surgeonId: "u-meier", anaesthetistId: "u-roth", requestedBy: "u-meier", status: "requested" });
}
