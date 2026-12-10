/**
 * Script of the presentation: slides and live steps through scenarios S1 to S4 (specs/system-overview.md).
 * A live step sets the ward to a moment of Paul Rochat's night (story minute = minutes from 00:00 of
 * the night of S2; negative is the evening before) and shows the app as one or two personas.
 */
export type ChapterId = "intro" | "S1" | "S2" | "S3" | "S4" | "close";
export type Device = "tablet" | "phone" | "desktop";

export interface FrameSpec {
  /** User name of the persona the frame acts as. */
  as: string;
  device: Device;
  /** Page to show; {rochat} is replaced by Paul's admission id. */
  path: string;
  caption: string;
}

export type SlideId = "title" | "requirements" | "news2" | "architecture" | "code-news2" | "verification" | "conclusion";

interface Base {
  chapter: ChapterId;
  title: string;
  reqs?: string[];
}
export interface SlideStep extends Base {
  kind: "slide";
  slide: SlideId;
}
export interface LiveStep extends Base {
  kind: "live";
  minute: number;
  /** Story time as shown, e.g. "02:41". */
  time: string;
  text: string;
  /** What the presenter can do live in this step. */
  hint?: string;
  frames: FrameSpec[];
  /** Shown big while the ward moves to this moment. */
  transition?: string;
  sound?: "medium" | "high";
}
export type Step = SlideStep | LiveStep;

export const CHAPTERS: Record<ChapterId, string> = {
  intro: "Introduction",
  S1: "S1 Admission",
  S2: "S2 Alarm and escalation",
  S3: "S3 Handover",
  S4: "S4 Data protection",
  close: "Conclusion",
};

const lea = (path: string): FrameSpec => ({ as: "lea.fontaine", device: "tablet", path, caption: "Léa Fontaine · nurse · ward tablet" });
const weber = (path: string): FrameSpec => ({ as: "jonas.weber", device: "phone", path, caption: "Dr. Jonas Weber · doctor on duty · phone" });
const nadia = (path: string): FrameSpec => ({ as: "nadia.rossier", device: "tablet", path, caption: "Nadia Rossier · early-shift nurse · ward tablet" });
const thomas = (path: string): FrameSpec => ({ as: "thomas.brunner", device: "desktop", path, caption: "Thomas Brunner · administrator" });

/**
 * 12 steps for 15 minutes, in the three parts the lecturer asked for:
 * introduction with goal, main requirements, system overview and NEWS2 (4 to 5 min, steps 1 to 4);
 * live demo of S1 to S4 with the NEWS2 algorithm shown right after its alarm (8 to 9 min, steps 5 to 10);
 * conclusion on the results, the project and the use of AI (1 to 2 min, steps 11 and 12).
 */
export const STEPS: Step[] = [
  { kind: "slide", chapter: "intro", slide: "title", title: "CareFlow Release 1: the problem and the goal" },
  { kind: "slide", chapter: "intro", slide: "requirements", title: "Main requirements" },
  { kind: "slide", chapter: "intro", slide: "architecture", title: "System overview", reqs: ["C5-NF3", "C6-NF3"] },
  { kind: "slide", chapter: "intro", slide: "news2", title: "NEWS2 in one slide", reqs: ["C1-F5", "C2-F2"] },

  {
    kind: "live", chapter: "S1", minute: -272, time: "19:28", title: "Léa admits Paul to bed 7",
    text: "Paul Rochat, 72, arrives after a heart attack. Léa admits him, assigns the free monitor MON-07 and records that he is alert and breathes room air. Within seconds his NEWS2 appears: 1, low risk.",
    hint: "Admit patient → Use scenario S1 data → Admit and start monitoring",
    reqs: ["C1-F2", "C1-F4", "C1-F5", "C2-F1"], frames: [lea("/ward")],
  },
  {
    kind: "live", chapter: "S2", minute: 161, time: "02:41", title: "NEWS2 rises from 2 to 6: alarm",
    transition: "That night · 02:40 · Paul breathes faster, his oxygen saturation falls",
    text: "Paul's tile turns orange and moves up, and the alarm sounds on every ward tablet. Léa is busy with another patient and cannot acknowledge. Dr. Weber's phone only shows what is escalated to him.",
    reqs: ["C2-F1", "C2-F2", "C6-NF1"], sound: "medium", frames: [lea("/ward"), weber("/escalations")],
  },
  { kind: "slide", chapter: "S2", slide: "code-news2", title: "Code: how NEWS2 turned Paul's values into 6", reqs: ["C1-F5", "C2-F2"] },
  {
    kind: "live", chapter: "S2", minute: 171, time: "02:51", title: "10 minutes without a reaction: escalated",
    transition: "10 minutes later · nobody acknowledged the alarm",
    text: "The server pages Dr. Weber, even with every tablet closed. His phone says why, and the trend shows since when Paul has been deteriorating. He examines Paul and closes the alarm with a required note.",
    hint: "On the phone: Open patient (trend) → back → Close with note",
    reqs: ["C2-F4", "C1-F6", "C2-F5"], sound: "high", frames: [lea("/ward"), weber("/escalations")],
  },
  {
    kind: "live", chapter: "S3", minute: 420, time: "07:00", title: "Handover, patient by patient",
    transition: "07:00 · the night shift hands over",
    text: "CareFlow prepared a summary for every patient: score and trend, the night's alarms with their notes, and Léa's remarks. Only the nurse checked in for the early shift can confirm; late items go to the head nurse.",
    hint: "Confirm takeover for Paul (bed 7)",
    reqs: ["C3-F1", "C3-F2", "C3-F3"], frames: [nadia("/handover")],
  },
  {
    kind: "live", chapter: "S4", minute: 840, time: "14:00", title: "Who looked at Paul's data?",
    transition: "The next afternoon · Paul has gone home",
    text: "Paul asks under Article 25 FADP who opened his data. Thomas filters the access log by patient and exports it. Every view and change is logged in a hash chain that cannot be edited unnoticed.",
    hint: "Patient: Rochat → Check integrity → Export CSV",
    reqs: ["C4-F4", "C5-NF2"], frames: [thomas("/admin/access-log")],
  },

  { kind: "slide", chapter: "close", slide: "verification", title: "Every requirement, tested" },
  { kind: "slide", chapter: "close", slide: "conclusion", title: "Conclusion and use of AI" },
];
