import { api, type Device, type PatientListItem } from "../api.js";
import { action, clear, emptyState, field, fmt, h, labelled, pill } from "../dom.js";
import type { View } from "./types.js";

const CONN_KIND: Record<string, string> = { online: "ok", offline: "critical", "never-seen": "neutral" };
const CAL_KIND: Record<string, string> = { ok: "ok", "due-soon": "warn", overdue: "critical" };

export const devices: View = async (main, ctx) => {
  const role = ctx.me.user.role;
  const render = async () => {
    const [list, patients] = await Promise.all([
      api.get<Device[]>("/devices"),
      role === "engineer" ? Promise.resolve([] as PatientListItem[]) : api.get<PatientListItem[]>("/patients"),
    ]);
    const myInpatients = patients.filter((p) => p.inTeam && p.caseType === "inpatient");

    const registerForm = h("form", { class: "grid-form" },
      labelled("Serial number", h("input", { name: "serialNo", required: true })),
      labelled("Type", h("select", { name: "type" }, ["bedside-monitor", "wearable-patch", "infusion-pump"].map((t) => h("option", { value: t }, t)))),
      labelled("Manufacturer", h("input", { name: "manufacturer", required: true })),
      labelled("Location", h("input", { name: "location", required: true })),
      labelled("Network ID", h("input", { name: "networkId", required: true })),
      labelled("Calibration due", h("input", { name: "calibrationDue", type: "date", required: true })),
      h("button", { class: "btn primary", type: "submit" }, "Register device"));
    registerForm.addEventListener("submit", action(async () => {
      const body = Object.fromEntries(["serialNo", "type", "manufacturer", "location", "networkId", "calibrationDue"].map((k) => [k, field(registerForm, k)]));
      await api.post("/devices", body);
      await render();
    }, "Device registered."));

    const pairForm = h("form", { class: "row" },
      labelled("Device", h("select", { name: "deviceId" }, list.filter((d) => d.status === "available").map((d) =>
        h("option", { value: d.id }, `${d.serialNo} (${d.type}${d.calibrationState !== "ok" ? ", calibration " + d.calibrationState : ""})`)))),
      labelled("Patient", h("select", { name: "patientId" }, myInpatients.map((p) => h("option", { value: p.id }, `${p.name}${p.bed ? " – bed " + p.bed : ""}`)))),
      h("button", { class: "btn primary", type: "submit" }, "Pair"));
    pairForm.addEventListener("submit", action(async () => {
      await api.post(`/devices/${field(pairForm, "deviceId")}/pair`, { patientId: field(pairForm, "patientId") });
      await render();
    }, "Device paired. Its data now goes to this patient's record."));

    clear(main,
      h("header", { class: "page-head" }, h("h2", null, role === "engineer" ? "Medical devices" : "Devices on my ward"),
        h("p", { class: "muted" }, "Connection, battery and calibration status of networked devices.")),
      role === "engineer" ? h("details", { class: "card" }, h("summary", null, h("strong", null, "Register a new device")), registerForm) : null,
      role !== "engineer" ? h("section", { class: "card" }, h("h3", null, "Pair a device with a patient"),
        h("p", { class: "muted" }, "In the ward the nurse scans wristband and device barcode; here you choose them from the lists."),
        myInpatients.length ? pairForm : emptyState("No inpatients in your team.")) : null,
      h("section", { class: "card" }, h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ["Serial", "Type", "Location", "Status", "Connection", "Battery", "Calibration", "Patient", ""].map((t) => h("th", null, t)))),
        h("tbody", null, list.map((d) => h("tr", null,
          h("td", null, h("strong", null, d.serialNo)), h("td", null, d.type), h("td", null, d.location),
          h("td", null, d.status),
          h("td", null, pill(d.connection, CONN_KIND[d.connection] ?? "neutral"), d.lastSeen ? h("small", { class: "muted" }, ` ${fmt.ago(d.lastSeen)}`) : null),
          h("td", null, d.batteryPercent !== undefined ? pill(`${d.batteryPercent} %`, d.batteryPercent < 20 ? "critical" : "ok") : "mains"),
          h("td", null, pill(`${fmt.date(d.calibrationDue)}`, CAL_KIND[d.calibrationState] ?? "neutral")),
          h("td", null, d.pairedPatientName ?? "—"),
          h("td", null, d.status === "paired" && role !== "engineer" ? h("button", { class: "btn small", onclick: action(async () => { await api.post(`/devices/${d.id}/unpair`); await render(); }, "Device unpaired.") }, "Unpair") : null))))))));
  };
  await render();
};
