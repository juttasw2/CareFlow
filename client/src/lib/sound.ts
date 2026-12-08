/**
 * Alarm tone made with the Web Audio API (no sound files, nothing loaded from elsewhere).
 * Browsers only allow sound after a user gesture, so the sound switch in the top bar unlocks it.
 */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
  } catch {
    ctx = null;
  }
}

function beep(at: number, freq: number, length: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

/** Medium priority: two rising tones. High priority: three fast high tones, twice. */
export function playAlarm(priority: "medium" | "high") {
  if (!ctx || ctx.state !== "running") return;
  const t = ctx.currentTime + 0.02;
  if (priority === "high") {
    [0, 0.16, 0.32, 0.8, 0.96, 1.12].forEach((d) => beep(t + d, 988, 0.12));
  } else {
    beep(t, 660, 0.22);
    beep(t + 0.28, 880, 0.3);
  }
}
