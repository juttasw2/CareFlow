import { api, ApiError, type Me, type Notification, type Role } from "./api.js";
import { action, clear, field, h, labelled, toast } from "./dom.js";
import { beds, operations, schedule } from "./views/admin.js";
import { wardDashboard } from "./views/dashboard.js";
import { devices } from "./views/devices.js";
import { audit, notifications } from "./views/dpo.js";
import { patientAppointments, patientPrivacy } from "./views/patient.js";
import { patientList, patientRecord } from "./views/records.js";
import { transfers } from "./views/transfers.js";
import type { AppContext, View } from "./views/types.js";

interface NavItem { hash: string; label: string; view: View }

const NAV: Record<Role, NavItem[]> = {
  patient: [
    { hash: "#/appointments", label: "Appointments", view: patientAppointments },
    { hash: "#/privacy", label: "Privacy & consent", view: patientPrivacy },
  ],
  nurse: [
    { hash: "#/dashboard", label: "Ward monitoring", view: wardDashboard },
    { hash: "#/patients", label: "Patients", view: patientList },
    { hash: "#/transfers", label: "Transfers", view: transfers },
    { hash: "#/devices", label: "Devices", view: devices },
  ],
  physician: [
    { hash: "#/dashboard", label: "Ward monitoring", view: wardDashboard },
    { hash: "#/patients", label: "Patients", view: patientList },
    { hash: "#/transfers", label: "Transfers", view: transfers },
    { hash: "#/operations", label: "Operations", view: operations },
  ],
  admin: [
    { hash: "#/schedule", label: "Appointments", view: schedule },
    { hash: "#/operations", label: "Operations", view: operations },
    { hash: "#/beds", label: "Beds", view: beds },
    { hash: "#/transfers", label: "Transfers", view: transfers },
  ],
  engineer: [{ hash: "#/devices", label: "Devices", view: devices }],
  dpo: [{ hash: "#/audit", label: "Audit log", view: audit }],
};

const DEMO_USERS: [string, string][] = [
  ["anna.keller", "Patient – Anna Keller"],
  ["lukas.meier", "Cardiologist – Dr. Lukas Meier"],
  ["sarah.rossi", "Nurse, cardiology – Sarah Rossi"],
  ["eva.schmid", "Emergency physician – Dr. Eva Schmid"],
  ["nina.huber", "Nurse, emergency – Nina Huber"],
  ["lea.fischer", "Nurse, psychiatry – Lea Fischer"],
  ["marco.bianchi", "Scheduling office – Marco Bianchi"],
  ["julia.weber", "Biomedical engineer – Julia Weber"],
  ["thomas.frei", "Data protection officer – Dr. Thomas Frei"],
];

const root = document.getElementById("app")!;
let cleanup: (() => void) | void;
let badgeTimer: number | undefined;

function renderLogin(message?: string) {
  if (badgeTimer) clearInterval(badgeTimer);
  const form = h("form", { class: "login-form" },
    h("h1", null, "CareFlow"),
    h("p", { class: "muted" }, "Hospital management with smart medical equipment"),
    message ? h("p", { class: "notice", role: "alert" }, message) : null,
    labelled("User name", h("input", { name: "username", autocomplete: "username", required: true })),
    labelled("Password", h("input", { name: "password", type: "password", autocomplete: "current-password", required: true })),
    h("button", { class: "btn primary wide", type: "submit" }, "Log in"));
  form.addEventListener("submit", action(async () => {
    await api.post("/auth/login", { username: field(form, "username"), password: field(form, "password") });
    await start();
  }));
  const fill = (u: string) => {
    (form.elements.namedItem("username") as HTMLInputElement).value = u;
    (form.elements.namedItem("password") as HTMLInputElement).value = "careflow";
    (form.querySelector("button[type=submit]") as HTMLButtonElement).focus();
  };
  clear(root, h("main", { class: "login" },
    form,
    h("aside", { class: "demo-users" },
      h("h2", null, "Demo accounts"),
      h("p", { class: "muted" }, "Password for all: careflow. Click to fill in."),
      h("ul", null, DEMO_USERS.map(([u, label]) => h("li", null, h("button", { class: "linklike", type: "button", onclick: () => fill(u) }, label)))))));
  (form.elements.namedItem("username") as HTMLInputElement).focus();
}

async function start() {
  let me: Me;
  try {
    me = await api.get<Me>("/auth/me");
  } catch {
    renderLogin();
    return;
  }
  const items = NAV[me.user.role];
  const main = h("main", { id: "main", tabindex: "-1" });
  const badge = h("span", { class: "badge", hidden: true });
  const nav = h("nav", { "aria-label": "Main" }, items.map((i) => h("a", { href: i.hash }, i.label)),
    h("a", { href: "#/notifications", class: "bell" }, "Notifications ", badge));

  const ctx: AppContext = {
    me,
    navigate: (hash) => { if (location.hash === hash) void route(); else location.hash = hash; },
    refreshBadge: () => void api.get<Notification[]>("/notifications").then((list) => {
      const unread = list.filter((n) => !n.read).length;
      badge.hidden = unread === 0;
      badge.textContent = String(unread);
    }).catch(() => undefined),
  };

  clear(root,
    h("a", { href: "#main", class: "skip" }, "Skip to content"),
    h("header", { class: "topbar" },
      h("div", { class: "brand" }, h("span", { class: "logo", "aria-hidden": "true" }), "CareFlow"),
      nav,
      h("div", { class: "who" },
        h("span", null, me.user.displayName, h("small", null, me.user.role)),
        h("button", { class: "btn small", onclick: action(async () => { await api.post("/auth/logout"); location.hash = ""; renderLogin(); }) }, "Log out"))),
    main);

  async function route() {
    if (typeof cleanup === "function") cleanup();
    cleanup = undefined;
    const [path, param] = location.hash.split("/").slice(1);
    let view: View | undefined = items.find((i) => i.hash === `#/${path}`)?.view;
    if (path === "notifications") view = notifications;
    if (path === "patient" && (me.user.role === "physician" || me.user.role === "nurse")) view = patientRecord;
    if (!view) { location.hash = items[0].hash; return; }
    for (const a of nav.querySelectorAll("a")) a.toggleAttribute("aria-current", a.getAttribute("href") === `#/${path}`);
    clear(main, h("p", { class: "muted loading" }, "Loading…"));
    try {
      cleanup = await view(main, ctx, param);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      clear(main, h("p", { class: "notice", role: "alert" }, e instanceof Error ? e.message : "Could not load this page."));
    }
    main.focus({ preventScroll: true });
  }

  window.onhashchange = () => void route();
  ctx.refreshBadge();
  badgeTimer = window.setInterval(ctx.refreshBadge, 10_000);
  await route();
}

window.addEventListener("careflow:logged-out", () => {
  if (typeof cleanup === "function") cleanup();
  window.onhashchange = null;
  renderLogin("Your session ended after 10 minutes without activity. Please log in again.");
  toast("Session ended.", "error");
});

void start();
