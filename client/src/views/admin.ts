import { api, type Appointment, type Bed, type Operation, type OrProposal, type PatientListItem, type Ward } from "../api.js";
import { action, clear, emptyState, fmt, h, labelled, pill } from "../dom.js";
import { bookingPanel } from "./patient.js";
import type { View } from "./types.js";

/** Scheduling office: appointments of all departments and booking for patients (C1-F3, C1-F4). */
export const schedule: View = async (main, ctx) => {
  const patients = await api.get<PatientListItem[]>("/patients");
  const patientSel = h("select", { "aria-label": "Patient" }, patients.map((p) => h("option", { value: p.id }, p.name)));
  const bookingHost = h("div");
  const listHost = h("section", { class: "card" });
  const showBooking = () => clear(bookingHost, bookingPanel({ patientId: patientSel.value, departments: ctx.me.departments, staff: true, onDone: () => void loadList() }));
  patientSel.addEventListener("change", showBooking);
  const loadList = async () => {
    const appts = await api.get<Appointment[]>("/appointments");
    clear(listHost, h("h3", null, `Upcoming appointments (${appts.length})`),
      appts.length ? h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ["When", "Patient", "Physician", "Room", "Type", ""].map((t) => h("th", null, t)))),
        h("tbody", null, appts.map((a) => h("tr", null,
          h("td", null, fmt.dateTime(a.start)), h("td", null, a.patientName ?? ""), h("td", null, a.physician ?? ""),
          h("td", null, a.room), h("td", null, pill(a.type, a.type === "urgent" ? "critical" : "neutral")),
          h("td", null, h("button", { class: "btn small danger", onclick: action(async () => { await api.del(`/appointments/${a.id}`); await loadList(); }, "Cancelled; the patient was notified.") }, "Cancel"))))))) : emptyState("No appointments."));
  };
  clear(main,
    h("header", { class: "page-head" }, h("h2", null, "Appointments")),
    listHost,
    h("section", { class: "card" }, h("h3", null, "Book for a patient"), labelled("Patient", patientSel)),
    bookingHost);
  await loadList();
  showBooking();
};

/** OR planning: proposals without resource conflicts, confirmation by the scheduler (C1-F6). */
export const operations: View = async (main, ctx) => {
  const render = async () => {
    const ops = await api.get<Operation[]>("/operations");
    const card = (o: Operation) => {
      const host = h("div");
      return h("article", { class: "card" },
        h("header", { class: "row spread" },
          h("div", null, h("strong", null, o.procedure), h("span", { class: "muted" }, ` · ${o.patientName} · ${o.durationMinutes} min`)),
          h("div", { class: "row" }, pill(o.urgency, o.urgency === "elective" ? "neutral" : "critical"), pill(o.status, o.status === "scheduled" ? "ok" : "warn"))),
        h("p", { class: "muted" }, `Surgeon ${o.surgeon} · anaesthetist ${o.anaesthetist}${o.requiredEquipment.length ? " · needs " + o.requiredEquipment.join(", ") : ""}`),
        o.plannedStart ? h("p", { class: "big" }, `${fmt.dateTime(o.plannedStart)} · ${o.room}`) : null,
        ctx.me.user.role === "admin" && o.status !== "scheduled" ? h("button", { class: "btn primary", onclick: action(async () => {
          const props = await api.get<OrProposal[]>(`/operations/${o.id}/proposals`);
          clear(host, props.length ? h("div", null, h("p", null, "Slots where room, team and equipment are free:"),
            h("div", { class: "slot-grid" }, props.map((p) => h("button", { class: "slot wide", onclick: action(async () => {
              await api.post(`/operations/${o.id}/schedule`, { roomId: p.roomId, start: p.start });
              await render();
            }, "Operation scheduled. Ward, anaesthesia and patient were notified.") }, fmt.dateTime(p.start), h("small", null, p.roomName))))) : emptyState("No free slot in the next 14 days."));
        }) }, "Find OR slot") : null,
        host);
    };
    clear(main,
      h("header", { class: "page-head" }, h("h2", null, "Operations"), h("p", { class: "muted" }, "Physicians request operations from the patient record. The scheduling office confirms a conflict-free slot.")),
      ops.length ? ops.map(card) : emptyState("No operation requests."));
  };
  await render();
};

/** Bed occupancy per ward (C1-F7). */
export const beds: View = async (main) => {
  const wards = await api.get<Ward[]>("/wards");
  const sections = await Promise.all(wards.map(async (w) => {
    const list = await api.get<Bed[]>(`/wards/${w.id}/beds`);
    const free = list.filter((b) => b.status === "free").length;
    return h("section", { class: "card" },
      h("h3", null, w.name, h("span", { class: "muted" }, ` · ${free} of ${list.length} free`)),
      h("div", { class: "beds" }, list.map((b) => h("div", { class: `bed bed-${b.status}` },
        h("strong", null, b.number), h("span", null, b.patientName ?? b.status)))));
  }));
  clear(main, h("header", { class: "page-head" }, h("h2", null, "Beds")), sections);
};
