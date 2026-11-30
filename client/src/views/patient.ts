import { api, ApiError, type AccessLogEntry, type Appointment, type Consent, type Slot } from "../api.js";
import { action, clear, emptyState, field, fmt, h, labelled, pill, toast } from "../dom.js";
import type { View } from "./types.js";

/** Groups slots by calendar day for a compact picker. */
function slotPicker(slots: Slot[], onPick: (s: Slot) => void): HTMLElement {
  if (!slots.length) return emptyState("No free slots in this period. Try a later date.");
  const days = new Map<string, Slot[]>();
  for (const s of slots) {
    const key = fmt.dayKey(s.start);
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(s);
  }
  return h("div", { class: "slot-days" }, [...days.entries()].slice(0, 10).map(([, list]) =>
    h("div", { class: "slot-day" },
      h("h4", null, fmt.date(list[0].start)),
      h("div", { class: "slot-grid" }, list.map((s) =>
        h("button", { class: "slot", type: "button", onclick: () => onPick(s), "aria-label": `${fmt.dateTime(s.start)} with ${s.physician}` },
          new Date(s.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" }),
          h("small", null, s.physician?.replace("Dr. ", "") ?? ""))),
      ))));
}

/** Booking flow used by patients and by the scheduling office (C1-F2, C1-F3, C1-F4). */
export function bookingPanel(opts: { patientId?: string; rescheduleId?: string; departments: { id: string; name: string }[]; onDone: () => void; staff: boolean }): HTMLElement {
  const results = h("div", { class: "slot-results", "aria-live": "polite" });
  const confirmBox = h("div");
  const dep = h("select", { name: "departmentId" }, opts.departments.filter((d) => d.id === "dep-cardio" || opts.staff).map((d) => h("option", { value: d.id }, d.name)));
  const from = h("input", { type: "date", name: "from", value: new Date().toISOString().slice(0, 10) });

  const showConfirm = (slot: Slot) => {
    const type = h("select", { name: "type" },
      h("option", { value: "follow-up" }, "Follow-up"),
      h("option", { value: "consultation" }, "Consultation"),
      opts.staff ? h("option", { value: "urgent" }, "Urgent") : null);
    const comment = h("textarea", { name: "comment", rows: 2, maxlength: 500 });
    const form = h("form", { class: "card confirm" },
      h("h4", null, opts.rescheduleId ? "Move appointment to" : "Book appointment"),
      h("p", { class: "big" }, fmt.dateTime(slot.start), " · ", slot.physician ?? "", " · room ", slot.room),
      opts.rescheduleId ? null : labelled("Appointment type", type),
      opts.rescheduleId ? null : labelled("Comment for the physician (optional)", comment),
      h("div", { class: "row" },
        h("button", { class: "btn primary", type: "submit" }, opts.rescheduleId ? "Confirm new time" : "Confirm booking"),
        h("button", { class: "btn", type: "button", onclick: () => clear(confirmBox) }, "Back")));
    form.addEventListener("submit", action(async () => {
      try {
        if (opts.rescheduleId) await api.post(`/appointments/${opts.rescheduleId}/reschedule`, { slotId: slot.id });
        else await api.post("/appointments", { slotId: slot.id, patientId: opts.patientId, type: field(form, "type"), comment: field(form, "comment") });
        toast(opts.rescheduleId ? "Appointment moved." : "Appointment booked. A confirmation was sent.");
        opts.onDone();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const alternatives = ((e.details as { alternatives?: Slot[] })?.alternatives ?? []).map((a) => ({ ...a, physician: slot.physician }));
          clear(confirmBox, h("div", { class: "card warn", role: "alert" },
            h("p", null, e.message, " Here are the next free slots:"),
            slotPicker(alternatives, showConfirm)));
          await search();
          return;
        }
        throw e;
      }
    }));
    clear(confirmBox, form);
    form.querySelector("button")?.focus();
  };

  const search = async () => {
    const fromIso = new Date(`${from.value || new Date().toISOString().slice(0, 10)}T00:00:00`).toISOString();
    const slots = await api.get<Slot[]>(`/slots?departmentId=${encodeURIComponent(dep.value)}&from=${encodeURIComponent(fromIso)}`);
    clear(results, slotPicker(slots, showConfirm));
  };
  dep.addEventListener("change", search);
  from.addEventListener("change", search);
  void search();

  return h("section", { class: "card" },
    h("h3", null, opts.rescheduleId ? "Choose a new time" : "Find a free slot"),
    h("div", { class: "row filters" }, labelled("Department", dep), labelled("From", from)),
    confirmBox, results);
}

export const patientAppointments: View = async (main, ctx) => {
  const render = async () => {
    const appts = await api.get<Appointment[]>("/appointments");
    const list = appts.length
      ? h("ul", { class: "list" }, appts.map((a) => h("li", { class: "list-item" },
          h("div", null,
            h("strong", null, fmt.dateTime(a.start)),
            h("div", { class: "muted" }, `${a.physician} · ${a.department} · room ${a.room}`)),
          pill(a.type, a.type === "urgent" ? "critical" : "neutral"),
          h("div", { class: "row" },
            h("button", { class: "btn", onclick: () => showBooking(a.id) }, "Reschedule"),
            h("button", { class: "btn danger", onclick: action(async () => { await api.del(`/appointments/${a.id}`); await render(); }, "Appointment cancelled.") }, "Cancel")))))
      : emptyState("You have no upcoming appointments.");
    clear(main,
      h("header", { class: "page-head" }, h("h2", null, "My appointments"), h("p", { class: "muted" }, "Online changes are possible up to 24 hours before the appointment.")),
      h("section", { class: "card" }, list),
      bookingHost);
    showBooking();
  };
  const bookingHost = h("div");
  const showBooking = (rescheduleId?: string) => clear(bookingHost, bookingPanel({
    rescheduleId, departments: ctx.me.departments, staff: false,
    onDone: () => { void render(); ctx.refreshBadge(); },
  }));
  await render();
};

const CONSENT_LABELS: Record<string, string> = {
  "share-with-gp": "Share discharge letters and reports with my GP",
  "epr-upload": "Upload documents to my electronic patient record (EPR)",
  research: "Use my anonymised data for research",
};

export const patientPrivacy: View = async (main) => {
  const render = async () => {
    const [{ current, history }, log] = await Promise.all([
      api.get<{ current: Consent[]; history: Consent[] }>("/me/consents"),
      api.get<AccessLogEntry[]>("/me/access-log"),
    ]);
    const isGranted = (type: string, section?: string) => current.some((c) => c.type === type && c.section === section && c.granted);
    const toggle = (type: string, label: string, section?: string) => {
      const box = h("input", { type: "checkbox", checked: isGranted(type, section) });
      box.addEventListener("change", action(async () => {
        await api.post("/me/consents", { type, granted: box.checked, section });
        await render();
      }, "Your choice was saved."));
      return h("label", { class: "check" }, box, h("span", null, label));
    };
    clear(main,
      h("header", { class: "page-head" }, h("h2", null, "Privacy and consent"), h("p", { class: "muted" }, "You decide who may see and share your data. Every change is recorded.")),
      h("div", { class: "grid-2" },
        h("section", { class: "card" },
          h("h3", null, "Sharing"),
          Object.entries(CONSENT_LABELS).map(([t, l]) => toggle(t, l)),
          h("h3", null, "Restricted record sections"),
          h("p", { class: "muted" }, "Restricted sections are visible only to your responsible physician, even in emergencies."),
          toggle("restrict-section", "Psychiatric history", "psychiatry"),
          toggle("restrict-section", "Laboratory results", "lab"),
          h("details", null, h("summary", null, `Change history (${history.length})`),
            h("ul", { class: "small-list" }, history.map((c) => h("li", null, `v${c.version} · ${c.type}${c.section ? " (" + c.section + ")" : ""}: ${c.granted ? "yes" : "no"} · ${fmt.dateTime(c.validFrom)}${c.validTo ? " – replaced" : ""}`))))),
        h("section", { class: "card" },
          h("h3", null, "My data"),
          h("p", null, "Download a copy of all data CareFlow stores about you (JSON)."),
          h("button", { class: "btn primary", onclick: action(async () => {
            const data = await api.get<unknown>("/me/export");
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
            const a = h("a", { href: url, download: "careflow-export.json" });
            document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
          }, "Export created.") }, "Download my data"))),
      h("section", { class: "card" },
        h("h3", null, "Who accessed my record"),
        log.length ? h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, ["When", "Who", "Role", "What", "Reason"].map((t) => h("th", null, t)))),
          h("tbody", null, log.map((e) => h("tr", { class: e.action === "break-the-glass" ? "row-warn" : "" },
            h("td", null, fmt.dateTime(e.timestamp)), h("td", null, e.who), h("td", null, e.role),
            h("td", null, e.action === "break-the-glass" ? pill("Emergency access", "critical") : e.dataItem),
            h("td", null, e.justification ?? "")))))) : emptyState("Nobody else has opened your record yet.")));
  };
  await render();
};
