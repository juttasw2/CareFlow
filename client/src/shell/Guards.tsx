import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { EMBED } from "../lib/embed";
import { isClinical, useSession, useWard } from "../lib/context";
import { useLiveMessages } from "../lib/live";
import { getPref } from "../lib/prefs";
import { navigate } from "../lib/router";
import { playAlarm } from "../lib/sound";
import { Icon } from "../ui/Icon";
import { useToast } from "../ui/kit";

const IDLE_MS = 15 * 60_000;
const WARN_MS = 60_000;

/**
 * C4-F1: the ward tablets are shared, so CareFlow locks after 15 minutes without input. Input on the
 * page is reported to the server about once a minute, so reading a page counts as activity too.
 */
export function IdleGuard({ onExpire }: { onExpire: () => void }) {
  const lastInput = useRef(Date.now());
  const lastPing = useRef(Date.now());
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const mark = () => (lastInput.current = Date.now());
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const t = setInterval(() => {
      const now = Date.now();
      const idle = now - lastInput.current;
      if (idle >= IDLE_MS) {
        clearInterval(t);
        onExpire();
        return;
      }
      setLeft(idle >= IDLE_MS - WARN_MS ? Math.ceil((IDLE_MS - idle) / 1000) : null);
      if (lastInput.current > lastPing.current && now - lastPing.current > 60_000) {
        lastPing.current = now;
        void api("/auth/session").catch(() => {});
      }
    }, 1000);
    return () => {
      clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, mark));
    };
  }, [onExpire]);

  if (left === null) return null;
  return (
    <div className="idle-warning" role="alert">
      <Icon name="lock" size={16} />
      CareFlow locks in {left} s because nobody used it.
      <button className="btn xs" onClick={() => (lastInput.current = Date.now(), setLeft(null))}>
        Stay signed in
      </button>
    </div>
  );
}

/** Seconds between reminder tones while an alarm is waiting for a nurse (C2-F2: alarm with sound). */
const REMINDER_MS = 30_000;

/** Shows new and escalated alarms as they happen, with a tone (C2-F2, C2-F4). */
export function AlarmNotifier() {
  const { user } = useSession();
  const { ward } = useWard();
  const toast = useToast();
  const lastTone = useRef(0);
  const warnedBlocked = useRef(false);

  const tone = (priority: "medium" | "high") => {
    // The presentation plays the tones itself; its device frames stay quiet.
    if (EMBED || !getPref("sound")) return;
    lastTone.current = Date.now();
    if (!playAlarm(priority) && !warnedBlocked.current) {
      warnedBlocked.current = true;
      toast({ title: "Alarm sound is blocked", text: "The browser plays sound only after you click or type on the page once.", kind: "info" });
    }
  };

  useLiveMessages((msg) => {
    if (msg.type !== "alarm" || !isClinical(user.role)) return;
    if (user.role === "doctor" && msg.event !== "escalated" && msg.priority !== "high") return;
    const tile = ward?.data?.tiles.find((t) => t.bed === msg.bed);
    const who = tile ? `Bed ${msg.bed}, ${tile.patient.displayName}` : `Bed ${msg.bed}`;
    const title =
      msg.event === "escalated" ? `Escalated to the doctor: ${who}`
        : msg.event === "priority" ? `High priority: ${who}`
          : msg.event === "recurred" ? `Alarm again: ${who}`
            : `New alarm: ${who}`;
    toast({
      title,
      text: msg.event === "recurred"
        ? "NEWS2 is above the alarm threshold again. The alarm is still open."
        : msg.priority === "high" ? "NEWS2 7 or more. Emergency assessment." : "NEWS2 alarm. Please assess the patient.",
      kind: "alarm",
      action: tile ? { label: "Open patient", onClick: () => navigate(`/patients/${tile.admissionId}`) } : undefined,
    });
    tone(msg.priority);
  });

  // Reminder: while an alarm is not acknowledged, nurses hear the tone again every 30 seconds.
  const waiting = user.role === "doctor" ? [] : (ward?.data?.openAlarms ?? []).filter((a) => !a.acknowledgedAt);
  const waitingPriority = waiting.length === 0 ? null : waiting.some((a) => a.priority === "high") ? "high" : "medium";
  const toneRef = useRef(tone);
  toneRef.current = tone;
  useEffect(() => {
    if (!waitingPriority || !isClinical(user.role)) return;
    const t = setInterval(() => {
      if (Date.now() - lastTone.current >= REMINDER_MS - 500) toneRef.current(waitingPriority);
    }, 1000);
    return () => clearInterval(t);
  }, [waitingPriority, user.role]);

  return null;
}
