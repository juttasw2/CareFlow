import { api, type AuditEntry, type Notification } from "../api.js";
import { action, clear, emptyState, fmt, h, labelled, pill } from "../dom.js";
import type { View } from "./types.js";

/** Data protection officer: audit log, chain verification, unusual access report (C4-F5). */
export const audit: View = async (main) => {
  const actionSel = h("select", { "aria-label": "Action" }, ["", "read", "write", "break-the-glass", "export", "login", "consent-change"].map((a) => h("option", { value: a }, a || "all actions")));
  const tableHost = h("div");
  const verifyHost = h("div", { "aria-live": "polite" });
  const reportHost = h("div");

  const load = async () => {
    const entries = await api.get<AuditEntry[]>(`/audit${actionSel.value ? "?action=" + actionSel.value : ""}`);
    clear(tableHost, entries.length ? h("div", { class: "table-wrap" }, h("table", { class: "compact" },
      h("thead", null, h("tr", null, ["#", "Time", "User", "Role", "Action", "Patient", "Item", "Justification"].map((t) => h("th", null, t)))),
      h("tbody", null, entries.map((e) => h("tr", { class: e.action === "break-the-glass" ? "row-warn" : "" },
        h("td", null, String(e.seq)), h("td", null, fmt.dateTime(e.timestamp)), h("td", null, e.user ?? ""), h("td", null, e.role),
        h("td", null, e.action === "break-the-glass" ? pill(e.action, "critical") : e.action), h("td", null, e.patientName ?? ""),
        h("td", null, e.dataItem), h("td", null, e.justification ?? "")))))) : emptyState("No entries."));
  };
  actionSel.addEventListener("change", () => void load());

  const report = await api.get<{ breakTheGlass: AuditEntry[]; bulkAccess: { user?: string; hourStart: string; records: number }[] }>("/audit/report");
  clear(reportHost,
    h("p", null, h("strong", null, String(report.breakTheGlass.length)), " emergency accesses and ", h("strong", null, String(report.bulkAccess.length)), " bulk accesses (> 50 records per hour) in the last 7 days."),
    report.breakTheGlass.length ? h("ul", { class: "small-list" }, report.breakTheGlass.map((e) => h("li", null, `${fmt.dateTime(e.timestamp)} · ${e.user} → ${e.patientName}: ${e.justification}`))) : null);

  clear(main,
    h("header", { class: "page-head" }, h("h2", null, "Audit log"), h("p", { class: "muted" }, "Every access to patient data. Entries are hash-chained and cannot be changed.")),
    h("div", { class: "grid-2" },
      h("section", { class: "card" }, h("h3", null, "Weekly report of unusual access"), reportHost),
      h("section", { class: "card" }, h("h3", null, "Integrity"),
        h("button", { class: "btn primary", onclick: action(async () => {
          const r = await api.get<{ valid: boolean; entries: number; brokenAt?: number }>("/audit/verify");
          clear(verifyHost, r.valid ? pill(`Chain valid · ${r.entries} entries`, "ok") : pill(`Chain broken at entry ${r.brokenAt}`, "critical"));
        }) }, "Verify hash chain"), verifyHost)),
    h("section", { class: "card" }, h("div", { class: "row" }, labelled("Filter", actionSel)), tableHost));
  await load();
};

export const notifications: View = async (main, ctx) => {
  const list = await api.get<Notification[]>("/notifications");
  await Promise.all(list.filter((n) => !n.read).map((n) => api.post(`/notifications/${n.id}/read`)));
  ctx.refreshBadge();
  clear(main,
    h("header", { class: "page-head" }, h("h2", null, "Notifications")),
    h("section", { class: "card" }, list.length ? h("ul", { class: "list" }, list.map((n) => h("li", { class: `list-item ${n.read ? "" : "unread"}` },
      h("div", null, h("strong", null, n.title), h("div", null, n.body)), h("span", { class: "muted" }, fmt.dateTime(n.createdAt))))) : emptyState("No notifications.")));
};
