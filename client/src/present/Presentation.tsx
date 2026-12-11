import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { REQUIREMENT_BY_ID } from "../../../shared/requirements";
import { formatTime } from "../../../shared/time";
import type { DemoDto } from "../../../shared/types";
import { api, errorText, post } from "../lib/api";
import type { PresentMessage } from "../lib/embed";
import { playAlarm, unlockAudio } from "../lib/sound";
import { Icon, Logo } from "../ui/Icon";
import { Slide } from "./slides";
import { CHAPTERS, STEPS, type ChapterId, type Device, type FrameSpec, type LiveStep, type Step } from "./steps";
import "./present.css";

/**
 * Presentation mode (demo only): slides and the live app in one screen. A live step sets the ward
 * to a moment of the story (time stands still until the next step) and shows the app in device
 * frames, each acting as one persona, so nobody has to sign in or out during the talk.
 * Keys: → / PageDown / Space next, ← / PageUp back, F full screen. A presentation clicker works too.
 */

const VIRTUAL: Record<Device, { w: number; h: number }> = {
  tablet: { w: 1280, h: 800 },
  desktop: { w: 1440, h: 900 },
  phone: { w: 390, h: 820 },
};
const CAPTION = 28;
const GAP = 28;

/** `/present?export`: the handout view used for the PDF (no buttons, no click hints, no transitions or sound). */
const EXPORT = new URLSearchParams(location.search).has("export");

const frameKey = (f: FrameSpec) => `${f.as}:${f.device}`;

/** Every device frame the talk will use, in the order of first use. */
const ALL_FRAMES: FrameSpec[] = [...new Map(STEPS.flatMap((s) => (s.kind === "live" ? s.frames : [])).map((f) => [frameKey(f), f])).values()];

function stepFromHash(): number {
  const n = Number(location.hash.replace("#", ""));
  return Number.isInteger(n) && n >= 1 && n <= STEPS.length ? n - 1 : 0;
}

export function Presentation() {
  const [index, setIndex] = useState(stepFromHash);
  const [demo, setDemo] = useState<DemoDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [transition, setTransition] = useState<{ time: string; text: string } | null>(null);
  const [menu, setMenu] = useState(false);
  /** Every frame opened so far stays loaded (hidden when not used), so going back and forth is instant. */
  const [frames, setFrames] = useState<Map<string, FrameSpec>>(new Map());
  const positionRef = useRef<number | null>(null);
  const goingRef = useRef(false);
  const step = STEPS[index];

  useEffect(() => {
    document.title = "CareFlow · Presentation";
    // Preload: the server prepares the ward for every live step in the background while the
    // introduction runs, so the next button does not have to wait for the night to be replayed.
    const minutes = STEPS.flatMap((s) => (s.kind === "live" ? [s.minute] : []));
    void post("/demo/prepare", { minutes }).catch(() => undefined);
    api<DemoDto>("/demo")
      .then((d) => {
        setDemo(d);
        positionRef.current = d.minute;
        // Preload: every persona's frame starts loading the app now, hidden, while the introduction
        // runs, so a live step only switches the page instead of loading the whole app.
        if (!EXPORT) {
          setFrames((prev) => {
            const m = new Map(prev);
            for (const f of ALL_FRAMES) if (!m.has(frameKey(f))) m.set(frameKey(f), f);
            return m;
          });
        }
      })
      .catch(() => setError("The presentation needs the demo mode of the CareFlow server (CAREFLOW_DEMO is not off)."));
  }, []);

  const go = useCallback(async (target: number) => {
    if (goingRef.current || target < 0 || target >= STEPS.length) return;
    goingRef.current = true;
    unlockAudio();
    const next = STEPS[target];
    try {
      if (next.kind === "live" && (positionRef.current === null || Math.abs(positionRef.current - next.minute) > 0.05)) {
        setBusy(true);
        const forward = target > index && !EXPORT;
        if (next.transition && forward) setTransition({ time: next.time, text: next.transition });
        const shown = performance.now();
        const d = await post<DemoDto>("/demo/goto", { minute: next.minute, scene: next.chapter.startsWith("S") ? next.chapter : null });
        positionRef.current = next.minute;
        setDemo(d);
        if (next.transition && forward) {
          const wait = 1300 - (performance.now() - shown);
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
      }
      if (next.kind === "live") {
        setFrames((prev) => {
          const m = new Map(prev);
          for (const f of next.frames) m.set(frameKey(f), f);
          return m;
        });
        if (next.sound && target > index && !EXPORT) setTimeout(() => playAlarm(next.sound!), 250);
      }
      setIndex(target);
      history.replaceState(null, "", `#${target + 1}`);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setTransition(null);
      goingRef.current = false;
    }
  }, [index]);

  // Open the step from the address (#n) once the demo state is known.
  const started = useRef(false);
  useEffect(() => {
    if (!demo || started.current) return;
    started.current = true;
    const s = STEPS[index];
    if (s.kind === "live") {
      if (positionRef.current !== null && Math.abs(positionRef.current - s.minute) <= 0.05) {
        setFrames((prev) => {
          const m = new Map(prev);
          for (const f of s.frames) m.set(frameKey(f), f);
          return m;
        });
      } else {
        goingRef.current = false;
        void (async () => {
          setBusy(true);
          try {
            const d = await post<DemoDto>("/demo/goto", { minute: s.minute, scene: s.chapter.startsWith("S") ? s.chapter : null });
            positionRef.current = s.minute;
            setDemo(d);
            setFrames((prev) => {
              const m = new Map(prev);
              for (const f of s.frames) m.set(frameKey(f), f);
              return m;
            });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        })();
      }
    }
  }, [demo, index]);

  const next = useCallback(() => void go(index + 1), [go, index]);
  const back = useCallback(() => void go(index - 1), [go, index]);

  useEffect(() => {
    const onKey = (key: string) => {
      if (key === "ArrowRight" || key === "PageDown" || key === " ") next();
      else if (key === "ArrowLeft" || key === "PageUp") back();
      else if (key === "f" || key === "F") void toggleFullscreen();
      else if (key === "Escape") setMenu(false);
    };
    const keydown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (["ArrowRight", "ArrowLeft", "PageDown", "PageUp", " ", "f", "F", "Escape"].includes(e.key)) {
        if (e.key === " " && t?.tagName === "BUTTON") return;
        e.preventDefault();
        onKey(e.key);
      }
    };
    const message = (e: MessageEvent<PresentMessage>) => {
      if (e.origin === location.origin && e.data?.type === "careflow:key") onKey(e.data.key);
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("message", message);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("message", message);
    };
  }, [next, back]);

  const ids = demo?.admissions ?? {};
  const resolve = useCallback((path: string) => path.replace(/\{(\w+)\}/g, (_, k: string) => ids[k] ?? k), [ids]);

  return (
    <div className={`present${EXPORT ? " exporting" : ""}`}>
      <div className={`present-stage${step.kind === "slide" ? " slide-mode" : ""}`}>
        {step.kind === "slide" && <Slide id={step.slide} />}
        <LiveStage step={step.kind === "live" ? step : null} frames={frames} resolve={resolve} />
        {transition && (
          <div className="present-transition">
            <span className="num">{transition.time}</span>
            <p>{transition.text}</p>
          </div>
        )}
        {busy && !transition && (
          <div className="present-busy">
            <span className="spinner" /> Setting the ward to {step.kind === "live" ? step.time : "…"}
          </div>
        )}
      </div>
      <StoryBar
        index={index}
        step={step}
        demo={demo}
        busy={busy}
        error={error}
        onBack={back}
        onNext={next}
        menu={menu}
        setMenu={setMenu}
        onJump={(i) => {
          setMenu(false);
          void go(i);
        }}
      />
    </div>
  );
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    /* not allowed in this browser */
  }
}

/* ------------------------------------------------------------------ Device frames */

interface Slot {
  left: number;
  top: number;
  scale: number;
  device: Device;
}

/** Places the frames of a step: one large device, or a tablet with a phone next to it. */
function layout(frames: FrameSpec[], w: number, h: number): Slot[] {
  const avail = h - CAPTION;
  if (frames.length === 1) {
    const v = VIRTUAL[frames[0].device];
    const scale = Math.min(w / v.w, avail / v.h);
    return [{ device: frames[0].device, scale, left: (w - v.w * scale) / 2, top: CAPTION + (avail - v.h * scale) / 2 }];
  }
  const [a, b] = frames;
  const va = VIRTUAL[a.device];
  const vb = VIRTUAL[b.device];
  const sb = Math.min(avail / vb.h, (w * 0.3) / vb.w);
  const wb = vb.w * sb;
  const sa = Math.min((w - wb - GAP) / va.w, avail / va.h);
  const wa = va.w * sa;
  const left = (w - wa - GAP - wb) / 2;
  return [
    { device: a.device, scale: sa, left, top: CAPTION + (avail - va.h * sa) / 2 },
    { device: b.device, scale: sb, left: left + wa + GAP, top: CAPTION + (avail - vb.h * sb) / 2 },
  ];
}

function LiveStage({ step, frames, resolve }: { step: LiveStep | null; frames: Map<string, FrameSpec>; resolve: (p: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const slots = useMemo(() => {
    const m = new Map<string, Slot>();
    if (step && size.w > 0) {
      const ls = layout(step.frames, size.w, size.h);
      step.frames.forEach((f, i) => m.set(frameKey(f), ls[i]));
    }
    return m;
  }, [step, size]);

  return (
    <div className={`live-stage${step ? "" : " hidden"}`} ref={ref}>
      {[...frames.entries()].map(([key, spec]) => {
        const current = step?.frames.find((f) => frameKey(f) === key);
        return <DeviceFrame key={key} spec={current ?? spec} slot={current ? slots.get(key) : undefined} path={resolve((current ?? spec).path)} />;
      })}
    </div>
  );
}

function DeviceFrame({ spec, slot, path }: { spec: FrameSpec; slot: Slot | undefined; path: string }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  // The marker gives frames their own cache entries, so a page cached before demo mode allowed
  // framing can never be reused for them.
  const [src] = useState(() => `${path}${path.includes("?") ? "&" : "?"}frame=${spec.device}`);
  const wanted = useRef(path);
  wanted.current = path;

  // Move the frame to the step's page without reloading it.
  useEffect(() => {
    iframe.current?.contentWindow?.postMessage({ type: "careflow:navigate", path } satisfies PresentMessage, location.origin);
  }, [path]);
  // A frame that (re)loads reports ready; send it to the wanted page.
  useEffect(() => {
    const onMsg = (e: MessageEvent<PresentMessage>) => {
      if (e.source === iframe.current?.contentWindow && e.data?.type === "careflow:ready" && e.data.path !== wanted.current) {
        iframe.current?.contentWindow?.postMessage({ type: "careflow:navigate", path: wanted.current } satisfies PresentMessage, location.origin);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const v = VIRTUAL[spec.device];
  const visible = !!slot;
  return (
    <div
      className={`device ${spec.device}${visible ? "" : " off"}`}
      style={slot ? { left: slot.left, top: slot.top, width: v.w * slot.scale, height: v.h * slot.scale } : undefined}
      aria-hidden={!visible}
    >
      <div className="device-caption">{spec.caption}</div>
      <div className="device-screen">
        <iframe
          ref={iframe}
          name={`careflow:${spec.as}:${spec.device}`}
          title={spec.caption}
          src={src}
          tabIndex={visible ? 0 : -1}
          style={{ width: v.w, height: v.h, transform: `scale(${slot?.scale ?? 0.5})` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Story bar */

function StoryBar({
  index, step, demo, busy, error, onBack, onNext, menu, setMenu, onJump,
}: {
  index: number;
  step: Step;
  demo: DemoDto | null;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onNext: () => void;
  menu: boolean;
  setMenu: (v: boolean) => void;
  onJump: (i: number) => void;
}) {
  const chapters = Object.keys(CHAPTERS) as ChapterId[];
  return (
    <footer className="story-bar">
      <div className="story-progress" aria-hidden="true">
        {chapters.map((c) => {
          const idx = STEPS.map((s, i) => (s.chapter === c ? i : -1)).filter((i) => i >= 0);
          return (
            <div key={c} className="seg" style={{ flex: idx.length }}>
              {idx.map((i) => (
                <span key={i} className={i < index ? "done" : i === index ? "now" : ""} />
              ))}
            </div>
          );
        })}
      </div>
      <div className="story-main">
        <div className="story-text">
          <div className="story-chapter">
            <span className={`chapter-tag ${step.chapter}`}>{CHAPTERS[step.chapter]}</span>
            {step.kind === "live" && (
              <span className="story-clock num" title="Story time: it only moves when you go to the next step">
                <Icon name="clock" size={14} /> {demo ? formatTime(demo.now) : step.time}
              </span>
            )}
          </div>
          <h2>{step.title}</h2>
          {step.kind === "live" && <p>{step.text}</p>}
          {error && (
            <p className="story-error">
              <Icon name="alert" size={14} /> {error}
            </p>
          )}
        </div>
        <div className="story-side">
          {step.kind === "live" && step.hint && (
            <div className="story-hint">
              <Icon name="info" size={12} /> <span>Try it in the device frame: {step.hint}</span>
            </div>
          )}
          {!!step.reqs?.length && (
            <div className="story-reqs">
              {step.reqs.map((id) => (
                <span key={id} className="req-chip" title={REQUIREMENT_BY_ID[id] ? `${id} ${REQUIREMENT_BY_ID[id].name}` : id}>
                  {id} <span>{REQUIREMENT_BY_ID[id]?.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="story-nav">
          <span className="story-count num">
            {index + 1} / {STEPS.length}
          </span>
          <button className="btn" onClick={onBack} disabled={busy || index === 0} aria-label="Previous step">
            <Icon name="chevronLeft" size={18} />
          </button>
          <button className="btn primary" onClick={onNext} disabled={busy || index === STEPS.length - 1}>
            Next <Icon name="chevronRight" size={18} />
          </button>
          <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="All steps" aria-expanded={menu}>
            <Icon name="menu" />
          </button>
        </div>
      </div>
      {menu && <StepMenu index={index} onJump={onJump} onClose={() => setMenu(false)} />}
    </footer>
  );
}

function StepMenu({ index, onJump, onClose }: { index: number; onJump: (i: number) => void; onClose: () => void }) {
  const chapters = Object.keys(CHAPTERS) as ChapterId[];
  return (
    <div className="step-menu" role="dialog" aria-label="All steps">
      <div className="step-menu-head">
        <div className="row" style={{ gap: 10 }}>
          <Logo size={22} />
          <b>Presentation</b>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <div className="step-menu-body">
        {chapters.map((c) => (
          <div key={c}>
            <div className="nav-label">{CHAPTERS[c]}</div>
            {STEPS.map((s, i) =>
              s.chapter === c ? (
                <button key={i} className={`step-item${i === index ? " active" : ""}`} onClick={() => onJump(i)}>
                  <span className="num muted">{i + 1}</span>
                  <span className="grow">{s.title}</span>
                  {s.kind === "live" ? <span className="num muted small">{s.time}</span> : <Icon name="file" size={14} className="muted" />}
                </button>
              ) : null,
            )}
          </div>
        ))}
      </div>
      <div className="step-menu-foot">
        <button className="btn sm" onClick={() => void toggleFullscreen()}>
          <Icon name="external" size={14} /> Full screen (F)
        </button>
        <a className="btn sm" href="/">
          <Icon name="logout" size={14} /> Open the app
        </a>
      </div>
      <p className="small muted" style={{ padding: "0 16px 14px" }}>
        Keys: → or Space next, ← back. A presentation clicker works too. Story time stands still between steps.
      </p>
    </div>
  );
}
