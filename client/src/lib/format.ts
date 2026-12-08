import { PARAMETER_INFO, type ColourBand, type NewsParameter, type ParameterScore } from "../../../shared/news2";
import { formatDuration, formatTime } from "../../../shared/time";
import type { AlarmDto, ScoreDto, TileDto } from "../../../shared/types";

export const BAND_LABEL: Record<ColourBand, string> = {
  high: "High",
  medium: "Medium",
  "red-score": "Red score",
  low: "Low",
  none: "Paused",
};

export const BAND_RANGE: Record<ColourBand, string> = {
  low: "Low, 0 to 4",
  "red-score": "Red score, 3 in one parameter",
  medium: "Medium, 5 or 6",
  high: "High, 7 or more",
  none: "Paused, a value is missing",
};

export function band(score: ScoreDto | null | undefined): ColourBand {
  return score?.band ?? "none";
}

/** "204 187 3": patient numbers grouped for reading aloud at the bedside. */
export function groupNumber(n: string): string {
  return n.replace(/(\d{3})(?=\d)/g, "$1 ");
}

export function param(score: ScoreDto | null | undefined, p: NewsParameter): ParameterScore | undefined {
  return score?.parameters.find((x) => x.parameter === p);
}

export function oxygenText(tile: Pick<TileDto, "manual">): string {
  if (!tile.manual) return "no manual observation yet";
  return tile.manual.supplementalOxygen ? "on oxygen" : "on room air";
}

/** Minutes since an ISO time, as "12 min" or "1 h 22 min". */
export function since(iso: string | null | undefined, now: Date): string {
  if (!iso) return "–";
  return formatDuration(now.getTime() - new Date(iso).getTime());
}

export function missingText(score: ScoreDto, now: Date): string {
  const names = score.missing.map((m) => PARAMETER_INFO[m].label.toLowerCase().replace(", scale 1", ""));
  const first = score.parameters.find((p) => score.missing.includes(p.parameter));
  if (score.missing.length === 1 && first?.at) return `No ${names[0]} for ${since(first.at, now)}`;
  if (score.missing.includes("consciousness")) return "Manual observation missing";
  return `Missing: ${names.join(", ")}`;
}

export function missingSince(score: ScoreDto): string | null {
  const ats = score.parameters.filter((p) => score.missing.includes(p.parameter) && p.at).map((p) => p.at!);
  return ats.sort()[0] ?? null;
}

export type AlarmTone = "red" | "orange" | "gray" | "green";

export function alarmTone(a: AlarmDto): AlarmTone {
  if (a.state === "closed") return "green";
  if (a.state === "escalated" && !a.acknowledgedAt) return "red";
  if (a.priority === "high" && a.state !== "acknowledged") return "red";
  if (a.state === "raised") return "orange";
  return "gray";
}

export function alarmStateLabel(a: AlarmDto): string {
  if (a.state === "closed") return "Closed";
  if (a.state === "escalated") return a.acknowledgedAt ? "Escalated, acknowledged" : "Escalated";
  if (a.state === "acknowledged") return "Acknowledged";
  return "New alarm";
}

export function triggerText(a: AlarmDto): string {
  const what = a.triggerTotal >= 5 ? `NEWS2 ${a.triggerTotal}` : `Red score, NEWS2 ${a.triggerTotal}`;
  return `${what} at ${formatTime(a.raisedAt)}`;
}

/** Explanation of the alarm in one to three sentences, in the order things happened (alarms panel, banner). */
export function alarmStory(a: AlarmDto, viewerName?: string): string {
  const you = (n: string | null) => (n && viewerName && n === viewerName ? "you" : n ?? "someone");
  const events: { at: string; rank: number; text: string }[] = [];
  events.push({
    at: a.raisedAt, rank: 0,
    text: a.triggerTotal >= 5
      ? `NEWS2 ${a.triggerTotal} at ${formatTime(a.raisedAt)}, the alarm threshold is 5.`
      : `Red score at ${formatTime(a.raisedAt)}: ${a.triggerSummary.split(", ")[0]}.`,
  });
  if (a.priorityRaisedAt) events.push({ at: a.priorityRaisedAt, rank: 1, text: `Rose to 7 or more at ${formatTime(a.priorityRaisedAt)}: high priority.` });
  if (a.escalatedAt) {
    const immediate = a.escalatedAt === a.raisedAt || a.escalatedAt === a.priorityRaisedAt;
    const who = a.escalatedTo && a.escalatedTo === viewerName ? "you were" : `${a.escalatedTo} was`;
    const text = !a.escalatedTo
      ? "No doctor is checked in, so the escalation waits for the next doctor who checks in."
      : immediate
        ? `High priority, so ${who} paged at once.`
        : `Not acknowledged within 10 minutes, so ${who} paged at ${formatTime(a.escalatedAt)}.`;
    events.push({ at: a.escalatedAt, rank: 2, text });
  }
  if (a.acknowledgedAt) events.push({ at: a.acknowledgedAt, rank: 3, text: `Acknowledged by ${you(a.acknowledgedBy)} at ${formatTime(a.acknowledgedAt)}.` });
  if (a.closedAt) events.push({ at: a.closedAt, rank: 4, text: `Closed by ${you(a.closedBy)} at ${formatTime(a.closedAt)}.` });
  events.sort((x, y) => x.at.localeCompare(y.at) || x.rank - y.rank);
  const out = events.map((e) => e.text);
  if (!a.acknowledgedAt && !a.escalatedAt && a.escalationDueAt) out.push(`Goes to the doctor at ${formatTime(a.escalationDueAt)} unless acknowledged.`);
  return out.join(" ");
}

export function initials(name: string): string {
  const parts = name.replace(/^Dr\.?\s+/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
