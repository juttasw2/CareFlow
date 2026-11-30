/** Minimal DOM helpers (no framework, following the L9 examples). */

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown>;

/** Creates an element: h("button", { class: "btn", onclick: fn }, "Save"). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") {
      el.addEventListener(key.slice(2), value as EventListener);
    } else if (key === "class") {
      el.className = String(value);
    } else if (key === "value" && "value" in el) {
      (el as HTMLInputElement).value = String(value);
    } else {
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: (Child | Child[])[]) {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: Element, ...children: (Child | Child[])[]) {
  el.replaceChildren();
  append(el, children);
}

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: Element[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el as SVGElement;
}

/** Short status message in the live region (screen readers announce it, NF-U2). */
export function toast(message: string, kind: "ok" | "error" = "ok") {
  const region = document.getElementById("toasts")!;
  const t = h("div", { class: `toast toast-${kind}`, role: kind === "error" ? "alert" : "status" }, message);
  region.append(t);
  setTimeout(() => t.remove(), 5000);
}

const TZ = "Europe/Zurich";
export const fmt = {
  dateTime: (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }),
  date: (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ }),
  time: (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ }),
  dayKey: (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }),
  ago: (iso: string) => {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return `${s} s ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    return `${Math.round(s / 3600)} h ago`;
  },
};

export const VITAL_LABEL: Record<string, string> = { heartRate: "Heart rate", spo2: "SpO₂", systolicBp: "Systolic BP", temperature: "Temperature" };
export const VITAL_SHORT: Record<string, string> = { heartRate: "HR", spo2: "SpO₂", systolicBp: "BP sys", temperature: "Temp" };

/** Wraps an async action on a button: disables it while running and shows errors as toasts. */
export function action(fn: () => Promise<unknown>, success?: string) {
  return async (ev: Event) => {
    ev.preventDefault();
    const btn = (ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : (ev.currentTarget as HTMLFormElement)?.querySelector?.("button[type=submit]")) as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    try {
      await fn();
      if (success) toast(success);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  };
}

/** Reads a form field by name. */
export function field(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  return el?.value.trim() ?? "";
}

export function labelled(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return h("div", { class: "field" }, h("label", { for: id }, label), control, hint ? h("small", { class: "hint" }, hint) : null);
}

export function pill(text: string, kind: string): HTMLElement {
  return h("span", { class: `pill pill-${kind}` }, text);
}

export function emptyState(text: string): HTMLElement {
  return h("p", { class: "empty" }, text);
}
