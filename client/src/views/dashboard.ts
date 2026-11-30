import { api, type Alarm, type Dashboard, type DashboardPatient, type Threshold, type VitalSign } from "../api.js";
import { action, clear, emptyState, fmt, h, pill, svg, VITAL_LABEL, VITAL_SHORT } from "../dom.js";
import type { View } from "./types.js";

const VITALS: VitalSign[] = ["heartRate", "spo2", "systolicBp", "temperature"];
const POLL_MS = 2000;

function outOfRange(t: Threshold | undefined, v: number): boolean {
  return !!t && ((t.min !== undefined && v < t.min) || (t.max !== undefined && v > t.max));
}

/** Small trend line with the threshold band (24 h, sampled). */
export function sparkline(values: number[], t?: Threshold): SVGElement {
  const w = 120, hgt = 32;
  if (values.length < 2) return svg("svg", { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, "aria-hidden": "true" });
  const lo = Math.min(...values, t?.min ?? Infinity) - 1;
  const hi = Math.max(...values, t?.max ?? -Infinity) + 1;
  const x = (i: number) => (i / (values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => hgt - 3 - ((v - lo) / (hi - lo || 1)) * (hgt - 6);
  const parts: Element[] = [];
  if (t?.min !== undefined) parts.push(svg("line", { x1: 0, x2: w, y1: y(t.min), y2: y(t.min), class: "spark-limit" }));
  if (t?.max !== undefined) parts.push(svg("line", { x1: 0, x2: w, y1: y(t.max), y2: y(t.max), class: "spark-limit" }));
  parts.push(svg("polyline", { points: values.map((v, i) => `${x(i)},${y(v)}`).join(" "), class: "spark-line" }));
  const last = values.at(-1)!;
  parts.push(svg("circle", { cx: x(values.length - 1), cy: y(last), r: 2.5, class: outOfRange(t, last) ? "spark-dot bad" : "spark-dot" }));
  return svg("svg", { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, "aria-hidden": "true" }, ...parts);
}

function alarmText(a: Alarm, name: string) {
  const level = ["nurse", "on-call physician", "department lead"][a.escalationLevel];
  return `${name}: ${VITAL_LABEL[a.vitalSign]} ${a.value} · raised ${fmt.ago(a.raisedAt)} · notified: ${level}`;
}

function bedCard(p: DashboardPatient, onAck: (id: string) => (ev: Event) => void, onScenario: (patientId: string, s: string) => void, canNavigate: (id: string) => void): HTMLElement {
  const alarmed = p.alarms.length > 0;
  return h("article", { class: `bed-card ${alarmed ? "alarmed" : ""}`, "aria-label": `Bed ${p.bed}, ${p.patientName}` },
    h("header", null,
      h("span", { class: "bed-no" }, p.bed),
      h("button", { class: "linklike", onclick: () => canNavigate(p.patientId) }, p.patientName),
      alarmed ? pill(`${p.alarms.length} alarm${p.alarms.length > 1 ? "s" : ""}`, "critical") : pill("stable", "ok")),
    h("div", { class: "vitals" }, VITALS.filter((v) => p.latest[v] || p.trend[v]).map((v) => {
      const latest = p.latest[v];
      const t = p.thresholds.find((x) => x.vitalSign === v);
      const bad = latest ? outOfRange(t, latest.value) : false;
      return h("div", { class: `vital ${bad ? "bad" : ""}` },
        h("span", { class: "vital-name" }, VITAL_SHORT[v]),
        h("span", { class: "vital-value" }, latest ? String(latest.value) : "–", h("small", null, latest?.unit ?? "")),
        sparkline(p.trend[v] ?? [], t));
    })),
    p.alarms.map((a) => h("div", { class: `alarm alarm-${a.priority}`, role: "alert" },
      h("span", null, `${a.priority.toUpperCase()} · ${VITAL_LABEL[a.vitalSign]} ${a.value}`, a.escalationLevel > 0 ? ` · escalated (level ${a.escalationLevel})` : ""),
      h("button", { class: "btn small", onclick: onAck(a.id) }, "Acknowledge"))),
    h("footer", null,
      h("span", { class: "muted" }, p.devices.map((d) => `${d.serialNo}${d.batteryPercent !== undefined ? ` (${d.batteryPercent} %)` : ""}`).join(", ") || "No devices paired"),
      h("label", { class: "demo" }, "Demo: ",
        (() => {
          const sel = h("select", { "aria-label": `Simulated signal for ${p.patientName}` },
            h("option", { value: "" }, "simulate…"),
            h("option", { value: "normal" }, "normal values"),
            h("option", { value: "desaturation" }, "SpO₂ drop"),
            h("option", { value: "tachycardia" }, "tachycardia"));
          sel.addEventListener("change", () => { if (sel.value) onScenario(p.patientId, sel.value); });
          return sel;
        })())));
}

export const wardDashboard: View = async (main, ctx) => {
  const wards = ctx.me.wards;
  if (!wards.length) { clear(main, emptyState("You are not assigned to a ward.")); return; }
  let wardId = wards[0].id;
  const grid = h("div", { class: "bed-grid" });
  const alarmBar = h("div", { class: "alarm-bar", "aria-live": "assertive" });
  const stamp = h("span", { class: "muted" });
  let busy = false;
  let paused = false; // do not redraw while the user is interacting with a select

  const ack = (id: string) => action(async () => { await api.post(`/alarms/${id}/acknowledge`); await load(); }, "Alarm acknowledged.");
  const scenario = (patientId: string, s: string) => void action(async () => {
    await api.post("/simulator/scenario", { patientId, scenario: s });
  }, s === "normal" ? "Simulator back to normal values." : "Simulator: signal changed. An alarm follows after the threshold delay.")(new Event("x"));

  const load = async () => {
    if (busy || paused) return;
    busy = true;
    try {
      const d = await api.get<Dashboard>(`/wards/${wardId}/dashboard`);
      const names = new Map(d.patients.map((p) => [p.patientId, p.patientName]));
      clear(alarmBar, d.alarms.length
        ? h("div", { class: "alarm-summary" }, h("strong", null, `${d.alarms.length} open alarm${d.alarms.length > 1 ? "s" : ""}`),
            h("ul", null, d.alarms.map((a) => h("li", null, alarmText(a, names.get(a.patientId) ?? "")))))
        : h("div", { class: "all-clear" }, "No open alarms."));
      clear(grid, d.patients.length ? d.patients.map((p) => bedCard(p, ack, scenario, (id) => ctx.navigate(`#/patient/${id}`))) : emptyState("No occupied beds."));
      clear(stamp, `Updated ${fmt.time(d.generatedAt)}`);
    } finally {
      busy = false;
    }
  };

  grid.addEventListener("focusin", (e) => { if ((e.target as HTMLElement).tagName === "SELECT") paused = true; });
  grid.addEventListener("focusout", () => { paused = false; });

  const wardSelect = h("select", { "aria-label": "Ward" }, wards.map((w) => h("option", { value: w.id }, w.name)));
  wardSelect.addEventListener("change", () => { wardId = wardSelect.value; void load(); });
  clear(main,
    h("header", { class: "page-head" }, h("h2", null, "Ward monitoring"), h("div", { class: "row" }, wards.length > 1 ? wardSelect : h("strong", null, wards[0].name), stamp)),
    alarmBar, grid);
  await load();
  const timer = setInterval(() => void load(), POLL_MS);
  return () => clearInterval(timer);
};
