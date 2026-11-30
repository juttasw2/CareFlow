import { api, ApiError, type PatientListItem, type PatientRecord, type UserView, type VitalSign } from "../api.js";
import { action, clear, emptyState, field, fmt, h, labelled, pill, toast, VITAL_LABEL } from "../dom.js";
import { sparkline } from "./dashboard.js";
import type { AppContext, View } from "./types.js";

export const patientList: View = async (main, ctx) => {
  const patients = await api.get<PatientListItem[]>("/patients");
  const search = h("input", { type: "search", placeholder: "Search by name", "aria-label": "Search patients" });
  const body = h("tbody");
  const render = () => {
    const q = search.value.toLowerCase();
    clear(body, patients.filter((p) => p.name.toLowerCase().includes(q)).map((p) => h("tr", null,
      h("td", null, h("a", { href: `#/patient/${p.id}` }, p.name)),
      h("td", null, fmt.date(p.dateOfBirth)),
      h("td", null, p.department ?? "–", p.bed ? ` · bed ${p.bed}` : ""),
      h("td", null, p.caseType ?? "–"),
      h("td", null, p.inTeam ? pill("my team", "ok") : pill("other team", "neutral")))));
  };
  search.addEventListener("input", render);
  render();
  clear(main,
    h("header", { class: "page-head" }, h("h2", null, "Patients"), h("p", { class: "muted" }, "You can open records of patients in your treatment team. Other records need an emergency justification.")),
    h("section", { class: "card" }, search, h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, ["Name", "Born", "Location", "Case", "Access"].map((t) => h("th", null, t)))), body))));
  void ctx;
};

function breakTheGlassForm(patientId: string, message: string, onGranted: () => void): HTMLElement {
  const reason = h("select", { name: "preset" },
    h("option", { value: "" }, "Choose a reason"),
    h("option", { value: "Medical emergency - patient unresponsive" }, "Medical emergency – patient unresponsive"),
    h("option", { value: "Urgent consultation requested by treating team" }, "Urgent consultation requested by treating team"),
    h("option", { value: "Resuscitation team call" }, "Resuscitation team call"));
  const text = h("textarea", { name: "text", rows: 2, placeholder: "Describe the situation" });
  const form = h("form", { class: "card warn" },
    h("h3", null, "Emergency access (break-the-glass)"),
    h("p", null, message, " In an emergency you can open the record for 24 hours. Your access is logged and the data protection officer and the responsible physician are informed."),
    labelled("Reason", reason), labelled("Details (required)", text),
    h("button", { class: "btn danger", type: "submit" }, "Open record in emergency"));
  form.addEventListener("submit", action(async () => {
    const r = [field(form, "preset"), field(form, "text")].filter(Boolean).join(": ");
    await api.post(`/patients/${patientId}/emergency-access`, { reason: r });
    onGranted();
  }, "Emergency access granted for 24 hours."));
  return form;
}

function vitalsBlock(rec: PatientRecord): HTMLElement {
  const by = new Map<VitalSign, number[]>();
  for (const o of rec.observations) (by.get(o.vitalSign) ?? by.set(o.vitalSign, []).get(o.vitalSign)!).push(o.value);
  if (!by.size) return emptyState("No device data in the last 6 hours.");
  return h("div", { class: "vitals wide" }, [...by.entries()].map(([v, values]) => h("div", { class: "vital" },
    h("span", { class: "vital-name" }, VITAL_LABEL[v]),
    h("span", { class: "vital-value" }, String(values.at(-1))),
    sparkline(values.slice(-60), rec.thresholds.find((t) => t.vitalSign === v)))));
}

function thresholdEditor(rec: PatientRecord, reload: () => void): HTMLElement {
  return h("div", { class: "table-wrap" }, h("table", { class: "compact" },
    h("thead", null, h("tr", null, ["Vital sign", "Min", "Max", "Delay (s)", ""].map((t) => h("th", null, t)))),
    h("tbody", null, rec.thresholds.map((t) => {
      const min = h("input", { type: "number", step: "any", value: t.min ?? "", "aria-label": `${VITAL_LABEL[t.vitalSign]} minimum` });
      const max = h("input", { type: "number", step: "any", value: t.max ?? "", "aria-label": `${VITAL_LABEL[t.vitalSign]} maximum` });
      const delay = h("input", { type: "number", min: 0, max: 600, value: t.delaySeconds, "aria-label": `${VITAL_LABEL[t.vitalSign]} delay` });
      return h("tr", null, h("td", null, VITAL_LABEL[t.vitalSign]), h("td", null, min), h("td", null, max), h("td", null, delay),
        h("td", null, h("button", { class: "btn small", onclick: action(async () => {
          await api.put(`/patients/${rec.patient.id}/thresholds`, { vitalSign: t.vitalSign, min: min.value, max: max.value, delaySeconds: delay.value });
          reload();
        }, "Threshold saved.") }, "Save")));
    }))));
}

async function transferForm(rec: PatientRecord, ctx: AppContext): Promise<HTMLElement> {
  const own = rec.cases.find((c) => c.type === "inpatient" && !c.dischargeDate);
  const deps = ctx.me.departments.filter((d) => d.name !== own?.department);
  const form = h("form", { class: "stack" },
    labelled("Transfer to", h("select", { name: "toDepartmentId" }, deps.map((d) => h("option", { value: d.id }, d.name)))),
    labelled("Reason", h("input", { name: "reason", required: true, placeholder: "e.g. NSTEMI confirmed, cardiology care" })),
    labelled("Urgency", h("select", { name: "urgency" }, ["urgent", "elective", "emergency"].map((u) => h("option", { value: u }, u)))),
    h("button", { class: "btn primary", type: "submit" }, "Request transfer"));
  form.addEventListener("submit", action(async () => {
    await api.post("/transfers", { patientId: rec.patient.id, toDepartmentId: field(form, "toDepartmentId"), reason: field(form, "reason"), urgency: field(form, "urgency") });
    ctx.navigate("#/transfers");
  }, "Transfer requested. The receiving department was notified."));
  return form;
}

async function operationForm(rec: PatientRecord, ctx: AppContext): Promise<HTMLElement> {
  const physicians = await api.get<Pick<UserView, "id" | "displayName" | "departmentIds">[]>("/physicians");
  const caseId = rec.cases.find((c) => !c.dischargeDate)?.id;
  const opt = (selected?: string) => physicians.map((p) => h("option", { value: p.id, selected: p.id === selected }, p.displayName));
  const form = h("form", { class: "stack" },
    labelled("Procedure", h("input", { name: "procedure", required: true, placeholder: "e.g. Pacemaker implantation" })),
    h("div", { class: "row" },
      labelled("Duration (min)", h("input", { name: "durationMinutes", type: "number", min: 15, max: 720, value: 90 })),
      labelled("Urgency", h("select", { name: "urgency" }, ["elective", "urgent", "emergency"].map((u) => h("option", { value: u }, u))))),
    h("div", { class: "row" },
      labelled("Surgeon", h("select", { name: "surgeonId" }, opt(ctx.me.user.id))),
      labelled("Anaesthetist", h("select", { name: "anaesthetistId" }, opt(physicians.find((p) => p.departmentIds.includes("dep-anaes"))?.id)))),
    labelled("Required equipment", h("input", { name: "equipment", placeholder: "comma separated, e.g. c-arm-x-ray" })),
    h("button", { class: "btn primary", type: "submit" }, "Request operation"));
  form.addEventListener("submit", action(async () => {
    await api.post("/operations", {
      caseId, procedure: field(form, "procedure"), durationMinutes: Number(field(form, "durationMinutes")), urgency: field(form, "urgency"),
      surgeonId: field(form, "surgeonId"), anaesthetistId: field(form, "anaesthetistId"),
      requiredEquipment: field(form, "equipment").split(",").map((s) => s.trim()).filter(Boolean),
    });
    form.reset();
  }, "Operation requested. The scheduling office will plan it."));
  return form;
}

export const patientRecord: View = async (main, ctx, patientId) => {
  if (!patientId) return;
  const role = ctx.me.user.role;
  const reload = () => void patientRecord(main, ctx, patientId);
  let rec: PatientRecord;
  try {
    rec = await api.get<PatientRecord>(`/patients/${patientId}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403 && (e.details as { code?: string })?.code === "BREAK_THE_GLASS_AVAILABLE") {
      clear(main, h("a", { href: "#/patients", class: "back" }, "← Patients"), breakTheGlassForm(patientId, e.message, reload));
      return;
    }
    throw e;
  }
  const p = rec.patient;
  const openCase = rec.cases.find((c) => !c.dischargeDate);
  const inTeam = rec.accessBasis === "treatment-team";

  const noteForm = h("form", { class: "stack" },
    h("div", { class: "row" },
      labelled("Section", h("select", { name: "section" }, ["general", "cardiology", "psychiatry", "lab"].map((s) => h("option", { value: s }, s))))),
    labelled("Note", h("textarea", { name: "text", rows: 3, required: true })),
    h("button", { class: "btn primary", type: "submit" }, "Add note"));
  noteForm.addEventListener("submit", action(async () => {
    await api.post(`/patients/${p.id}/notes`, { section: field(noteForm, "section"), text: field(noteForm, "text") });
    reload();
  }, "Note saved."));

  const orderForm = h("form", { class: "row" },
    h("input", { name: "description", placeholder: "New order, e.g. Chest X-ray", "aria-label": "New order", required: true }),
    h("button", { class: "btn", type: "submit" }, "Add order"));
  orderForm.addEventListener("submit", action(async () => {
    await api.post(`/patients/${p.id}/orders`, { description: field(orderForm, "description") });
    reload();
  }, "Order created."));

  clear(main,
    h("a", { href: "#/patients", class: "back" }, "← Patients"),
    h("header", { class: "page-head record-head" },
      h("div", null,
        h("h2", null, p.name),
        h("p", { class: "muted" }, `born ${fmt.date(p.dateOfBirth)} · AHV ${p.ahvNumber} · ${p.insurance}`)),
      rec.accessBasis === "break-the-glass" ? pill("Emergency access – logged", "critical") : pill(rec.accessBasis.replace("-", " "), "neutral")),
    h("div", { class: "grid-3" },
      h("section", { class: "card" }, h("h3", null, "Diagnosis"), h("p", { class: "big" }, p.mainDiagnosis ?? "Not documented")),
      h("section", { class: "card" }, h("h3", null, "Allergies"), p.allergies.length ? p.allergies.map((a) => pill(a, "critical")) : h("p", null, "None known")),
      h("section", { class: "card" }, h("h3", null, "Medication"), h("ul", { class: "small-list" }, p.activeMedication.map((m) => h("li", null, m))))),
    h("section", { class: "card" },
      h("h3", null, "Current case"),
      openCase ? h("p", null, `${openCase.type} · ${openCase.department}${openCase.bed ? " · bed " + openCase.bed : ""} · since ${fmt.date(openCase.admissionDate)} · responsible: ${openCase.responsiblePhysician ?? "–"}`) : emptyState("No open case.")),
    h("section", { class: "card" }, h("h3", null, "Vital signs (last 6 h)"), vitalsBlock(rec),
      rec.alarms.length ? h("details", null, h("summary", null, `Alarm history (${rec.alarms.length})`),
        h("ul", { class: "small-list" }, rec.alarms.map((a) => h("li", null, `${fmt.dateTime(a.raisedAt)} · ${VITAL_LABEL[a.vitalSign]} ${a.value} · ${a.priority} · ${a.status}`)))) : null),
    role === "physician" && inTeam ? h("section", { class: "card" }, h("h3", null, "Alarm thresholds"), thresholdEditor(rec, reload)) : null,
    h("div", { class: "grid-2" },
      h("section", { class: "card" },
        h("h3", null, "Clinical notes"),
        rec.hiddenSections.length ? h("p", { class: "notice" }, `The patient restricted these sections: ${rec.hiddenSections.join(", ")}. Only the responsible physician can see them.`) : null,
        rec.notes.length ? h("ul", { class: "notes" }, rec.notes.map((n) => h("li", null,
          h("div", { class: "muted" }, `${fmt.dateTime(n.createdAt)} · ${n.author ?? ""} · `, pill(n.section, "neutral")), h("p", null, n.text)))) : emptyState("No notes."),
        rec.accessBasis !== "transfer-target" ? noteForm : null),
      h("section", { class: "card" },
        h("h3", null, "Orders"),
        rec.orders.length ? h("ul", { class: "small-list" }, rec.orders.map((o) => h("li", null, o.description, " ", pill(o.status, o.status === "open" ? "warn" : "ok")))) : emptyState("No orders."),
        role === "physician" ? orderForm : null)),
    inTeam && openCase?.type === "inpatient" ? h("details", { class: "card" }, h("summary", null, h("strong", null, "Request transfer to another department")), await transferForm(rec, ctx)) : null,
    role === "physician" && inTeam ? h("details", { class: "card" }, h("summary", null, h("strong", null, "Request operation")), await operationForm(rec, ctx)) : null,
  );
  void toast;
};
