import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { REQUIREMENT_BY_ID, REQUIREMENTS } from "../../../shared/requirements";
import type { AlarmDto, ScoreDto } from "../../../shared/types";
import { alarmStateLabel, alarmTone, band, BAND_LABEL } from "../lib/format";
import { usePref } from "../lib/prefs";
import { navigate } from "../lib/router";
import { Icon, type IconName } from "./Icon";

/* ------------------------------------------------------------------ Requirement tags */

/** Expands "C2-F2..C2-F5" style ranges: ids are given explicitly, the label may abbreviate them. */
export function Req({ ids, label }: { ids: string | string[]; label?: string }) {
  const show = usePref("showReq");
  const list = (Array.isArray(ids) ? ids : ids.split(/,\s*/)).filter((id) => REQUIREMENT_BY_ID[id]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (!show || list.length === 0) return null;
  return (
    <>
      <button type="button" ref={ref} className="req" onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))} aria-label={`Requirement ${list.join(", ")}`}>
        {label ?? list.join(", ")}
      </button>
      {open && <ReqPopover anchor={ref.current} ids={list} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReqPopover({ anchor, ids, onClose }: { anchor: HTMLElement | null; ids: string[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: -9999, left: -9999 });
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const a = anchor.getBoundingClientRect();
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
    const below = a.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, a.top - h - 6) : below;
    setPos({ top, left });
  }, [anchor]);
  useOutside(ref, onClose, anchor);
  return (
    <div className="popover" ref={ref} style={pos} role="dialog" onClick={(e) => e.stopPropagation()}>
      {ids.map((id) => {
        const r = REQUIREMENT_BY_ID[id];
        return (
          <div key={id} style={{ marginBottom: ids.length > 1 ? 12 : 0 }}>
            <h4>
              <span className="req">{r.id}</span>
              {r.name}
            </h4>
            <p>{r.description}</p>
            {r.acceptance && (
              <>
                <div className="k">Acceptance criterion</div>
                <p>{r.acceptance}</p>
              </>
            )}
            {r.note && (
              <>
                <div className="k">Clarification</div>
                <p>{r.note}</p>
              </>
            )}
            <div className="k">Verified by</div>
            <ul>
              {r.tests.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        );
      })}
      <button className="link-btn small" onClick={() => (onClose(), navigate(`/requirements#${ids[0]}`))}>
        Open traceability
      </button>
    </div>
  );
}

export const REQUIREMENT_COUNT = REQUIREMENTS.length;

/* ------------------------------------------------------------------ Hooks */

export function useOutside(ref: React.RefObject<HTMLElement | null>, onOutside: () => void, ignore?: HTMLElement | null) {
  const cb = useRef(onOutside);
  cb.current = onOutside;
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || ignore?.contains(t)) return;
      cb.current();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && cb.current();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [ref, ignore]);
}

/* ------------------------------------------------------------------ Modal */

export function Modal({
  title, description, icon, onClose, children, footer, wide, tone,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  tone?: "red" | "blue";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Runs once when the dialog opens. Callers pass a new onClose on every render (the live pages
  // re-render every few seconds), so depending on it would move the focus back to the first field
  // while the nurse is typing in another one.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), textarea, select");
    (first ?? ref.current)?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      prev?.focus?.();
    };
  }, []);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" ref={ref} tabIndex={-1}>
        <div className="modal-head">
          {icon && (
            <div className={`banner-icon ${tone ?? ""}`} style={{ display: "grid", placeItems: "center", width: 40, height: 40, borderRadius: "50%", flex: "none", background: tone === "red" ? "var(--high-tint)" : "var(--primary-tint)", color: tone === "red" ? "var(--high)" : "var(--primary)" }}>
              <Icon name={icon} size={20} />
            </div>
          )}
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {children && <div className="modal-body">{children}</div>}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Toasts */

export interface ToastInput {
  title: string;
  text?: string;
  kind?: "success" | "error" | "info" | "alarm";
  action?: { label: string; onClick: () => void };
}
interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<(t: ToastInput) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const push = useCallback((t: ToastInput) => {
    const id = nextId.current++;
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.kind === "alarm" ? 12_000 : t.kind === "error" ? 7000 : 4000);
  }, []);
  const icon: Record<string, IconName> = { success: "checkCircle", error: "alertCircle", info: "info", alarm: "bell" };
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind ?? "info"}`} role={t.kind === "error" || t.kind === "alarm" ? "alert" : "status"}>
            <span className="ic">
              <Icon name={icon[t.kind ?? "info"]} size={20} />
            </span>
            <div className="body">
              <b>{t.title}</b>
              {t.text && <p>{t.text}</p>}
              {t.action && (
                <button className="link-btn small" style={{ marginTop: 4 }} onClick={() => (t.action!.onClick(), setItems((xs) => xs.filter((x) => x.id !== t.id)))}>
                  {t.action.label}
                </button>
              )}
            </div>
            <button className="icon-btn" style={{ width: 24, height: 24 }} aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ------------------------------------------------------------------ Score display */

export function ScoreBox({ score, size }: { score: ScoreDto | null | undefined; size?: "sm" | "lg" | "xl" }) {
  const b = band(score);
  const value = score?.status === "complete" ? score.total : "–";
  return (
    <span className={`score ${b}${size ? ` ${size}` : ""}`} aria-label={`NEWS2 ${value}, ${BAND_LABEL[b]}`}>
      {value}
    </span>
  );
}

export function BandChip({ score }: { score: ScoreDto | null | undefined }) {
  const b = band(score);
  if (!score || score.status !== "complete") {
    return <span className="band-chip none">{score?.status === "not-applicable" ? "NEWS2 not used" : "NEWS2 paused"}</span>;
  }
  const risk = score.redScore && score.risk === "low" ? "red score" : score.risk;
  return (
    <span className={`band-chip ${b}`}>
      <b>{score.total}</b>NEWS2 {risk}
    </span>
  );
}

export function AlarmPill({ alarm }: { alarm: AlarmDto }) {
  const tone = alarmTone(alarm);
  return <span className={`pill ${tone}`}>{alarmStateLabel(alarm)}</span>;
}

export function PriorityPill({ priority }: { priority: AlarmDto["priority"] }) {
  return <span className={`pill plain ${priority === "high" ? "red" : "orange"}`}>{priority === "high" ? "High" : "Medium"}</span>;
}

/** Step sparkline of the hourly maximum NEWS2 (6 hours) on the tile. */
export function Sparkline({ values, tone }: { values: (number | null)[]; tone: string }) {
  const w = 56;
  const h = 24;
  const max = Math.max(8, ...values.map((v) => v ?? 0));
  const y = (v: number) => h - 2 - (v / max) * (h - 4);
  const step = w / Math.max(values.length, 1);
  let d = "";
  values.forEach((v, i) => {
    if (v === null) return;
    const x0 = i * step;
    const x1 = (i + 1) * step;
    d += `${d && values[i - 1] !== null ? "L" : "M"}${x0.toFixed(1)},${y(v).toFixed(1)}L${x1.toFixed(1)},${y(v).toFixed(1)}`;
  });
  const colour = tone === "high" ? "var(--high)" : tone === "medium" ? "var(--medium)" : tone === "red-score" ? "#CA8504" : "var(--text-3)";
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <line x1="0" x2={w} y1={y(5)} y2={y(5)} stroke="var(--border-strong)" strokeDasharray="2 2" />
      <path d={d} fill="none" stroke={colour} strokeWidth="1.5" />
    </svg>
  );
}

/* ------------------------------------------------------------------ States */

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading" />;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="stack" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: i === 0 ? 48 : 120 }} />
      ))}
    </div>
  );
}

export function Empty({ icon = "info", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="icon">
        <Icon name={icon} size={20} />
      </div>
      <h3>{title}</h3>
      {children && <div>{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card">
      <Empty icon="alertCircle" title="This page could not be loaded">
        <p>{message}</p>
        {onRetry && (
          <button className="btn sm" style={{ marginTop: 12 }} onClick={onRetry}>
            <Icon name="refresh" size={16} /> Try again
          </button>
        )}
      </Empty>
    </div>
  );
}

/* ------------------------------------------------------------------ Menu */

export interface MenuItem {
  label: string;
  icon?: IconName;
  onClick: () => void;
  danger?: boolean;
  hidden?: boolean;
}

export function MenuButton({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const visible = items.filter((i) => !i.hidden);
  if (visible.length === 0) return null;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="btn" style={{ width: 40, padding: 0 }} aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="menu" style={{ top: 44, left: 0 }} role="menu">
          {visible.map((i) => (
            <button key={i.label} className={i.danger ? "danger" : ""} role="menuitem" onClick={() => (setOpen(false), i.onClick())}>
              {i.icon && <Icon name={i.icon} size={16} />}
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Switch({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; title?: string }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={checked} title={title} onClick={() => onChange(!checked)}>
      <span className="track" />
      <span className="label">{label}</span>
    </button>
  );
}

export function Avatar({ name, role, size }: { name: string; role?: string; size?: "lg" }) {
  const parts = name.replace(/^Dr\.?\s+/i, "").split(/\s+/).filter(Boolean);
  const text = ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  return <span className={`avatar ${role ?? ""} ${size ?? ""}`}>{text}</span>;
}
