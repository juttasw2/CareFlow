import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatTime } from "../../../shared/time";
import { Db } from "../data/db";
import { createServices } from "../services";
import { SystemClock } from "../services/context";
import type { DemoDto } from "../../../shared/types";
import { DomainError } from "../model";
import type { Services } from "../services";
import { buildStory, SCENES, STORY_RANGE, storyDay, storyMinute, storyTime } from "./scenes";
import { demoApiKey, PATIENT_BY_NUMBER, PATIENTS, readingsAt, vitalsAt } from "./story";

const snapshotKey = (day: string, minute: number) => `${day}_${minute}`;

export interface MonitorFeed {
  apiKey: string;
  readings: ReturnType<typeof readingsAt>;
}

/**
 * Story engine of the demo and presentation mode: sets the ward to any moment of the story
 * (a scenario S1 to S4 or a presentation step), keeps the story clock still there, and tells the simulator which
 * vital signs each monitor measures. Not available when CAREFLOW_DEMO=off.
 */
export class DemoService {
  constructor(private readonly services: Services, private readonly clock: SystemClock, private readonly onReload: (reason: string) => void) {}

  private get store() {
    return this.services.ctx.store;
  }

  /**
   * Restores the story where it was before the restart and lets the story clock run from there.
   * Only the presentation stops the clock (on a live step); using the app starts it again.
   * An empty database gets scenario S2.
   */
  start() {
    const meta = this.store.meta;
    if (!meta.get("story_day")) this.load("S2");
    else {
      const frozen = meta.get("clock_frozen_at");
      if (frozen) this.clock.freezeAt(new Date(frozen));
      else this.clock.setOffset(Number(meta.get("clock_offset_ms") ?? 0));
    }
    this.resume();
  }

  /**
   * Lets a stopped story clock run again from where it stands (called on start and on every sign-in).
   * With a stopped clock every reading and observation gets the same time, so trends and the
   * 10-minute escalation would not move.
   */
  resume() {
    if (!this.clock.isFrozen) return;
    this.setRunning(true);
  }

  load(scene: string): DemoDto {
    const s = SCENES.find((x) => x.id === scene);
    if (!s) throw new DomainError(404, "Unknown scenario.");
    return this.goto(s.minute, s.id);
  }

  /**
   * Sets the ward to its state at a story minute (minutes from 00:00 of the story day) by replaying
   * the night through the real services, and stops the story clock there (presentation mode).
   */
  goto(minute: number, scene: string | null = null): DemoDto {
    if (!Number.isFinite(minute) || minute < STORY_RANGE.min || minute > STORY_RANGE.max) {
      throw new DomainError(422, `Choose a story minute from ${STORY_RANGE.min} to ${STORY_RANGE.max}.`);
    }
    const day = storyDay(new Date());
    const snapshot = this.snapshots.get(snapshotKey(day, minute));
    if (snapshot && existsSync(snapshot)) {
      this.store.db.restoreFrom(snapshot);
      this.clock.freezeAt(storyTime(day, minute));
    } else {
      buildStory(this.services, this.clock, minute, day);
      this.keepSnapshot(day, minute, this.store.db);
    }
    this.store.meta.set("story_day", day);
    this.store.meta.set("scene", scene ?? SCENES.filter((x) => x.minute <= minute).at(-1)?.id ?? "S1");
    this.persistClock();
    this.onReload(`Story set to ${formatTime(this.clock.now())}`);
    this.services.ctx.events.emit("changed", ["ward", "alarms", "handover", "shift", "monitors", "clock"]);
    return this.status();
  }

  /**
   * Prepares the moments of the story the presentation will show, in the background: each is
   * replayed once in a separate database and kept as a snapshot, so goto() to that minute only
   * restores it (tens of milliseconds) instead of replaying the night (about a second).
   * The ward the app shows is not touched while this runs.
   */
  prepare(minutes: number[]): { preparing: number } {
    const day = storyDay(new Date());
    const wanted = [...new Set(minutes)]
      .filter((m) => Number.isFinite(m) && m >= STORY_RANGE.min && m <= STORY_RANGE.max)
      .slice(0, 20)
      .filter((m) => !this.snapshots.has(snapshotKey(day, m)) && !this.queued.has(snapshotKey(day, m)));
    for (const m of wanted) {
      this.queued.add(snapshotKey(day, m));
      this.queue.push({ day, minute: m });
    }
    this.drain();
    return { preparing: this.queue.length };
  }

  private snapshots = new Map<string, string>();
  private queued = new Set<string>();
  private queue: { day: string; minute: number }[] = [];
  private draining = false;
  private snapshotDir: string | undefined;

  private drain() {
    if (this.draining) return;
    this.draining = true;
    const step = () => {
      const job = this.queue.shift();
      if (!job) {
        this.draining = false;
        return;
      }
      const key = snapshotKey(job.day, job.minute);
      try {
        if (!this.snapshots.has(key)) {
          const db = new Db(":memory:");
          try {
            const clock = new SystemClock();
            buildStory(createServices(db, clock), clock, job.minute, job.day);
            this.keepSnapshot(job.day, job.minute, db);
          } finally {
            db.close();
          }
        }
      } catch (err) {
        console.warn(`Could not prepare story minute ${job.minute}:`, err);
      } finally {
        this.queued.delete(key);
      }
      // One moment at a time, so requests in between are answered.
      setImmediate(step);
    };
    setImmediate(step);
  }

  private keepSnapshot(day: string, minute: number, db: Db) {
    try {
      if (!this.snapshotDir) {
        this.snapshotDir = mkdtempSync(path.join(tmpdir(), "careflow-story-"));
        const dir = this.snapshotDir;
        process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
      }
      const key = snapshotKey(day, minute);
      const file = path.join(this.snapshotDir, `${key.replace(/[^0-9a-z-]/gi, "_")}.db`);
      rmSync(file, { force: true });
      db.snapshotTo(file);
      this.snapshots.set(key, file);
    } catch (err) {
      console.warn("Could not keep a story snapshot:", err);
    }
  }

  advance(minutes: number): DemoDto {
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 240) throw new DomainError(422, "Move the clock forward by 1 to 240 minutes.");
    this.clock.advance(minutes * 60_000);
    this.persistClock();
    this.services.tick(); // escalations due now are sent at once instead of within 30 s
    this.services.ctx.events.emit("changed", ["ward", "alarms", "handover", "shift", "clock"]);
    return this.status();
  }

  /** Lets story time run with real time, or stops it (the default: time moves only when the presenter moves it). */
  setRunning(running: boolean): DemoDto {
    if (running && this.clock.isFrozen) this.clock.setNow(this.clock.now());
    if (!running && !this.clock.isFrozen) this.clock.freezeAt(this.clock.now());
    this.persistClock();
    this.services.ctx.events.emit("changed", ["clock"]);
    return this.status();
  }

  private persistClock() {
    this.store.meta.set("clock_offset_ms", String(this.clock.offset));
    this.store.meta.set("clock_frozen_at", this.clock.isFrozen ? this.clock.now().toISOString() : "");
  }

  /** Admission ids of the story patients, so the presentation can open a patient's page. */
  private admissionIds(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of PATIENTS) {
      const patient = this.store.patients.byNumber(p.patientNumber);
      if (!patient) continue;
      const adms = this.store.admissions.forPatient(patient.id);
      const last = adms.at(-1);
      if (last) out[p.key] = last.id;
    }
    return out;
  }

  status(): DemoDto {
    const day = this.store.meta.get("story_day") ?? storyDay(new Date());
    const now = this.clock.now();
    return {
      enabled: true,
      now: now.toISOString(),
      minute: Math.round(storyMinute(day, now) * 10) / 10,
      running: !this.clock.isFrozen,
      scene: this.store.meta.get("scene") ?? null,
      admissions: this.admissionIds(),
      scenes: SCENES.map((s) => ({
        id: s.id, title: s.title, description: s.description, minute: s.minute,
        time: s.id === "S4" ? `next day ${formatTime(storyTime(day, s.minute))}` : formatTime(storyTime(day, s.minute)),
      })),
    };
  }

  /** What each assigned monitor measures right now; the simulator sends it through the real API. */
  feed(): MonitorFeed[] {
    const store = this.store;
    const day = store.meta.get("story_day");
    if (!day) return [];
    const now = this.clock.now();
    const minute = storyMinute(day, now);
    const out: MonitorFeed[] = [];
    for (const a of store.assignments.allActive()) {
      const monitor = store.monitors.byId(a.monitorId);
      const adm = store.admissions.byId(a.admissionId);
      if (!monitor?.active || !adm) continue;
      const patient = store.patients.byId(adm.patientId)!;
      const story = PATIENT_BY_NUMBER.get(patient.patientNumber);
      let treated: number | null = null;
      if (story?.afterTreatment) {
        const from = storyTime(day, story.afterTreatment.deteriorationFrom).toISOString();
        const closed = store.alarms.forAdmission(adm.id).filter((x) => x.raisedAt >= from && x.closedAt).map((x) => x.closedAt!).sort()[0];
        if (closed) treated = storyMinute(day, new Date(closed));
      }
      const vitals = vitalsAt(story, minute, treated);
      out.push({ apiKey: demoApiKey(monitor.serialNumber), readings: readingsAt(story?.key ?? patient.patientNumber, vitals, now) });
    }
    return out;
  }
}
