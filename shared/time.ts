/**
 * Ward time and shifts (C3-F1): early 07:00 to 15:00, late 15:00 to 23:00, night 23:00 to 07:00.
 * All shift rules use the hospital's local time (Europe/Zurich), independent of the server's time zone.
 */

export const WARD_TIME_ZONE = "Europe/Zurich";

export type ShiftName = "early" | "late" | "night";

export interface Shift {
  name: ShiftName;
  /** Local date on which the shift starts, YYYY-MM-DD. */
  date: string;
  /** Stable key, e.g. "2026-12-06:night". */
  key: string;
  start: string;
  end: string;
}

export const SHIFT_LABEL: Record<ShiftName, string> = { early: "Early shift", late: "Late shift", night: "Night shift" };
const SHIFT_START_HOUR: Record<ShiftName, number> = { early: 7, late: 15, night: 23 };
const SHIFT_HOURS = 8;

/** Minutes before the end of a shift when the handover summary is available (C3-F1). */
export const HANDOVER_AVAILABLE_BEFORE_END_MIN = 30;
/** Minutes after the start of a shift until handover items must be confirmed (C3-F3). */
export const HANDOVER_CONFIRM_WITHIN_MIN = 30;

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: WARD_TIME_ZONE,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23",
});

export interface WardParts { year: number; month: number; day: number; hour: number; minute: number; second: number }

/** formatToParts is slow and shift calculations ask for the same instants again and again. */
const partsCache = new Map<number, WardParts>();

export function wardParts(d: Date): WardParts {
  const t = d.getTime();
  const hit = partsCache.get(t);
  if (hit) return { ...hit };
  const out: Record<string, number> = {};
  for (const p of partsFormatter.formatToParts(d)) if (p.type !== "literal") out[p.type] = Number(p.value);
  const parts = { year: out.year, month: out.month, day: out.day, hour: out.hour === 24 ? 0 : out.hour, minute: out.minute, second: out.second };
  if (partsCache.size >= 20_000) partsCache.clear();
  partsCache.set(t, parts);
  return { ...parts };
}

/** Converts a local ward time to the absolute instant (handles summer time). */
export function wardTimeToDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = wardParts(new Date(guess));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    guess += asUtc - shown;
  }
  return new Date(guess);
}

export function isoDate(p: { year: number; month: number; day: number }): string {
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return isoDate({ year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() });
}

export function makeShift(name: ShiftName, date: string): Shift {
  const [y, m, d] = date.split("-").map(Number);
  const start = wardTimeToDate(y, m, d, SHIFT_START_HOUR[name]);
  const endDate = name === "night" ? addDays(date, 1) : date;
  const [ey, em, ed] = endDate.split("-").map(Number);
  const end = wardTimeToDate(ey, em, ed, (SHIFT_START_HOUR[name] + SHIFT_HOURS) % 24);
  return { name, date, key: `${date}:${name}`, start: start.toISOString(), end: end.toISOString() };
}

export function shiftAt(t: Date): Shift {
  const p = wardParts(t);
  const today = isoDate(p);
  if (p.hour >= 7 && p.hour < 15) return makeShift("early", today);
  if (p.hour >= 15 && p.hour < 23) return makeShift("late", today);
  if (p.hour >= 23) return makeShift("night", today);
  return makeShift("night", addDays(today, -1));
}

export function nextShift(s: Shift): Shift {
  if (s.name === "early") return makeShift("late", s.date);
  if (s.name === "late") return makeShift("night", s.date);
  return makeShift("early", addDays(s.date, 1));
}

export function previousShift(s: Shift): Shift {
  if (s.name === "early") return makeShift("night", addDays(s.date, -1));
  if (s.name === "late") return makeShift("early", s.date);
  return makeShift("late", s.date);
}

export function shiftFromKey(key: string): Shift {
  const [date, name] = key.split(":");
  return makeShift(name as ShiftName, date);
}

/** ISO week (Monday start) containing the ward-local date of t, e.g. "2026-W49". */
export function isoWeekOf(t: Date): string {
  const p = wardParts(t);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dayNum = d.getUTCDay() || 7; // Monday = 1 … Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // Thursday of this week decides the year
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Monday (local date) and the start/end instants of an ISO week. */
export function weekRange(week: string): { monday: string; start: Date; end: Date; days: string[] } {
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!m) throw new Error(`Invalid week "${week}"`);
  const year = Number(m[1]);
  const w = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const mondayW1 = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86_400_000);
  const monday = new Date(mondayW1.getTime() + (w - 1) * 7 * 86_400_000);
  const mondayIso = isoDate({ year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate() });
  const days = Array.from({ length: 7 }, (_, i) => addDays(mondayIso, i));
  const [y1, m1, d1] = mondayIso.split("-").map(Number);
  const [y2, m2, d2] = addDays(mondayIso, 7).split("-").map(Number);
  return { monday: mondayIso, start: wardTimeToDate(y1, m1, d1), end: wardTimeToDate(y2, m2, d2), days };
}

export function shiftWeek(week: string, delta: number): string {
  const { start } = weekRange(week);
  return isoWeekOf(new Date(start.getTime() + delta * 7 * 86_400_000 + 12 * 3_600_000));
}

/* ---------- Formatting (NHS clinical UI conventions: 14-Mar-1954, 24-hour clock) ---------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatTime(iso: string | Date | null | undefined, withSeconds = false): string {
  if (!iso) return "–";
  const p = wardParts(new Date(iso));
  const hm = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  return withSeconds ? `${hm}:${String(p.second).padStart(2, "0")}` : hm;
}

export function formatDate(iso: string | Date): string {
  const p = wardParts(new Date(iso));
  return `${String(p.day).padStart(2, "0")}-${MONTHS[p.month - 1]}-${p.year}`;
}

/** Formats a plain date (YYYY-MM-DD, e.g. a date of birth) without time zone shifts. */
export function formatPlainDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${String(d).padStart(2, "0")}-${MONTHS[m - 1]}-${y}`;
}

export function formatDateTime(iso: string | Date): string {
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}

export function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  if (totalMin < 1) return "less than 1 min";
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function shiftLabel(s: Shift): string {
  return `${SHIFT_LABEL[s.name]}, ${formatTime(s.start)} to ${formatTime(s.end)}`;
}
