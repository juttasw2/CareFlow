import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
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

/** Shows new and escalated alarms as they happen, with an optional tone (C2-F2, C2-F4). */
export function AlarmNotifier() {
  const { user } = useSession();
  const { ward } = useWard();
  const toast = useToast();
  useLiveMessages((msg) => {
    if (msg.type !== "alarm" || !isClinical(user.role)) return;
    if (user.role === "doctor" && msg.event === "raised" && msg.priority !== "high") return;
    const tile = ward?.data?.tiles.find((t) => t.bed === msg.bed);
    const who = tile ? `Bed ${msg.bed}, ${tile.patient.displayName}` : `Bed ${msg.bed}`;
    const title =
      msg.event === "escalated" ? `Escalated to the doctor: ${who}` : msg.event === "priority" ? `High priority: ${who}` : `New alarm: ${who}`;
    toast({
      title,
      text: msg.priority === "high" ? "NEWS2 7 or more. Emergency assessment." : "NEWS2 alarm. Please assess the patient.",
      kind: "alarm",
      action: tile ? { label: "Open patient", onClick: () => navigate(`/patients/${tile.admissionId}`) } : undefined,
    });
    if (getPref("sound")) playAlarm(msg.priority);
  });
  return null;
}
