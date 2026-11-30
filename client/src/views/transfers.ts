import { api, ApiError, type Bed, type Transfer, type TransferSummary } from "../api.js";
import { action, clear, emptyState, fmt, h, labelled, pill, toast, VITAL_LABEL } from "../dom.js";
import type { View } from "./types.js";

const STATUS_KIND: Record<string, string> = { requested: "warn", accepted: "info", "in-transit": "info", completed: "ok", rejected: "critical", cancelled: "neutral" };
const STEPS = ["requested", "accepted", "in-transit", "completed"];

function summaryView(s: TransferSummary): HTMLElement {
  return h("div", { class: "summary" },
    s.missingMandatoryFields.length ? h("p", { class: "notice", role: "alert" }, `Missing mandatory data: ${s.missingMandatoryFields.join(", ")}. The transfer cannot be accepted yet.`) : null,
    h("dl", null,
      h("dt", null, "Main diagnosis"), h("dd", null, s.mainDiagnosis ?? "—"),
      h("dt", null, "Responsible physician"), h("dd", null, s.responsiblePhysician ?? "—"),
      h("dt", null, "Allergies"), h("dd", null, s.allergies.join(", ") || "None known"),
      h("dt", null, "Active medication"), h("dd", null, s.activeMedication.join(", ") || "—"),
      h("dt", null, "Open orders"), h("dd", null, s.openOrders.join(", ") || "None"),
      h("dt", null, "Isolation"), h("dd", null, s.isolation ?? "None"),
      h("dt", null, "Last vital signs (6 h)"), h("dd", null, s.lastVitalSigns.map((v) => `${VITAL_LABEL[v.vitalSign]} ${v.value} ${v.unit}`).join(" · ") || "No data")),
    h("p", { class: "muted" }, `Generated ${fmt.dateTime(s.generatedAt)}`));
}

export const transfers: View = async (main, ctx) => {
  const myDeps = ctx.me.user.departmentIds;
  const render = async () => {
    const list = await api.get<Transfer[]>("/transfers");
    const card = (t: Transfer) => {
      const incoming = myDeps.includes(t.toDepartmentId);
      const outgoing = myDeps.includes(t.fromDepartmentId);
      const details = h("div");
      const actions: HTMLElement[] = [];
      const showSummary = h("button", { class: "btn", onclick: action(async () => {
        clear(details, summaryView(await api.get<TransferSummary>(`/transfers/${t.id}/summary`)));
      }) }, "Transfer summary");
      if (incoming && t.status === "requested") {
        actions.push(h("button", { class: "btn primary", onclick: action(async () => {
          const ward = ctx.me.wards.find((w) => w.departmentId === t.toDepartmentId);
          if (!ward) throw new Error("No ward found for your department.");
          const beds = (await api.get<Bed[]>(`/wards/${ward.id}/beds`)).filter((b) => b.status === "free");
          const sel = h("select", { name: "bed" }, beds.map((b) => h("option", { value: b.id }, `Bed ${b.number}`)));
          const form = h("form", { class: "row" }, labelled("Free bed", sel), h("button", { class: "btn primary", type: "submit" }, "Accept and reserve bed"));
          form.addEventListener("submit", action(async () => {
            try {
              await api.post(`/transfers/${t.id}/accept`, { bedId: sel.value });
              toast("Transfer accepted. Bed reserved.");
              await render();
            } catch (e) {
              if (e instanceof ApiError && e.status === 422) clear(details, summaryView(await api.get<TransferSummary>(`/transfers/${t.id}/summary`)));
              throw e;
            }
          }));
          clear(details, beds.length ? form : emptyState("No free bed on your ward."), summaryView(await api.get<TransferSummary>(`/transfers/${t.id}/summary`)));
        }) }, "Review and accept"));
        actions.push(h("button", { class: "btn danger", onclick: action(async () => {
          const reason = window.prompt("Reason for rejection");
          if (!reason) return;
          await api.post(`/transfers/${t.id}/reject`, { reason });
          await render();
        }, "Transfer rejected.") }, "Reject"));
      }
      if (outgoing && t.status === "accepted") {
        actions.push(h("button", { class: "btn primary", onclick: action(async () => {
          const r = await api.post<{ unpairedDevices: string[] }>(`/transfers/${t.id}/depart`);
          toast(`Patient left the ward.${r.unpairedDevices.length ? " Unpaired: " + r.unpairedDevices.join(", ") : ""}`);
          await render();
        }) }, "Patient leaves ward"));
      }
      if (incoming && t.status === "in-transit") {
        actions.push(h("button", { class: "btn primary", onclick: action(async () => { await api.post(`/transfers/${t.id}/arrive`); await render(); }, "Arrival confirmed. Your team is now responsible.") }, "Confirm arrival"));
      }
      if (outgoing && (t.status === "requested" || t.status === "accepted")) {
        actions.push(h("button", { class: "btn", onclick: action(async () => { await api.post(`/transfers/${t.id}/cancel`); await render(); }, "Transfer cancelled.") }, "Cancel"));
      }
      const stepIndex = STEPS.indexOf(t.status);
      return h("article", { class: "card transfer" },
        h("header", { class: "row spread" },
          h("div", null, h("strong", null, t.patientName), h("span", { class: "muted" }, ` · ${t.from} → ${t.to}`)),
          pill(t.status, STATUS_KIND[t.status] ?? "neutral")),
        h("ol", { class: "steps", "aria-label": "Transfer progress" }, STEPS.map((s, i) => h("li", { class: stepIndex >= i ? "done" : "" }, s))),
        h("p", null, t.reason, " ", pill(t.urgency, t.urgency === "emergency" ? "critical" : "neutral"), h("span", { class: "muted" }, ` · requested ${fmt.dateTime(t.requestedAt)}`)),
        t.rejectionReason ? h("p", { class: "notice" }, `Rejected: ${t.rejectionReason}`) : null,
        h("div", { class: "row" }, showSummary, ...actions),
        details);
    };
    const open = list.filter((t) => ["requested", "accepted", "in-transit"].includes(t.status));
    const done = list.filter((t) => !open.includes(t));
    clear(main,
      h("header", { class: "page-head" }, h("h2", null, "Patient transfers"), h("p", { class: "muted" }, "Requests from and to your department. The sending team stays responsible until arrival is confirmed.")),
      open.length ? open.map(card) : emptyState("No open transfers."),
      done.length ? h("details", null, h("summary", null, `Closed transfers (${done.length})`), done.map(card)) : null);
  };
  await render();
};
