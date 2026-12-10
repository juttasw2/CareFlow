/**
 * Alarm tone made with the Web Audio API (no sound files, nothing loaded from elsewhere).
 * Browsers only allow sound after a user gesture: the first click or key press on the page
 * unlocks it (signing in is one), and so does the sound switch in the top bar.
 */
let ctx: AudioContext | null = null;
const listeners = new Set<() => void>();

export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== "running") void ctx.resume().then(notify, notify);
    ctx.onstatechange = notify;
  } catch {
    ctx = null;
  }
  notify();
}

function notify() {
  listeners.forEach((l) => l());
}

/** True when the browser lets this page play sound. */
export function audioReady(): boolean {
  return ctx?.state === "running";
}

export function subscribeAudio(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Any click or key press unlocks the sound, so alarms are audible without first finding the switch.
if (typeof window !== "undefined") {
  const unlock = () => {
    unlockAudio();
    if (audioReady()) {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    }
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
}

function beep(at: number, freq: number, length: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

/** Medium priority: two rising tones. High priority: three fast high tones, twice. Returns false if the browser blocks sound. */
export function playAlarm(priority: "medium" | "high"): boolean {
  if (!ctx) unlockAudio();
  if (!ctx || ctx.state !== "running") return false;
  const t = ctx.currentTime + 0.02;
  if (priority === "high") {
    [0, 0.16, 0.32, 0.8, 0.96, 1.12].forEach((d) => beep(t + d, 988, 0.12));
  } else {
    beep(t, 660, 0.22);
    beep(t + 0.28, 880, 0.3);
  }
  return true;
}
