import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { PARAMETER_INFO, type VitalParameter } from "../../../shared/news2";
import { formatTime, wardParts } from "../../../shared/time";
import type { TrendDto, TrendPoint } from "../../../shared/types";

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const t = (iso: string) => new Date(iso).getTime();

function hourTicks(from: number, to: number, hours: number): number[] {
  const every = hours <= 6 ? 1 : hours <= 12 ? 2 : 4;
  const first = Math.ceil(from / 3_600_000) * 3_600_000;
  const out: number[] = [];
  // full ward hours (Europe/Zurich) that are a multiple of the step
  for (let x = first; x <= to; x += 3_600_000) if (wardParts(new Date(x)).hour % every === 0) out.push(x);
  return out;
}

/**
 * C1-F6 NEWS2 trend with the alarm, escalation and closing on the time axis (design D screen 2).
 * Medium and high bands are shaded; the dashed line is the alarm threshold of 5 (C2-F2).
 */
export function TrendChart({ trend, height = 230 }: { trend: TrendDto; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const m = { l: 30, r: 14, t: 12, b: 26 };
  const w = width - m.l - m.r;
  const h = height - m.t - m.b;
  const from = t(trend.from);
  const to = t(trend.to);
  const totals = trend.news2.map((p) => p.total ?? 0);
  const yMax = Math.max(10, Math.ceil((Math.max(0, ...totals) + 1) / 2) * 2);
  const X = (ms: number) => m.l + ((ms - from) / (to - from)) * w;
  const Y = (v: number) => m.t + h - (v / yMax) * h;

  // Step path with gaps where the score was incomplete.
  let line = "";
  let area = "";
  const pts = trend.news2;
  pts.forEach((p, i) => {
    const x0 = X(Math.max(from, t(p.t)));
    const x1 = X(i + 1 < pts.length ? t(pts[i + 1].t) : to);
    if (p.total === null) return;
    const y = Y(p.total);
    const prev = i > 0 ? pts[i - 1].total : null;
    line += `${prev === null ? "M" : "L"}${x0.toFixed(1)},${y.toFixed(1)}L${x1.toFixed(1)},${y.toFixed(1)}`;
    area += `M${x0.toFixed(1)},${Y(0)}L${x0.toFixed(1)},${y.toFixed(1)}L${x1.toFixed(1)},${y.toFixed(1)}L${x1.toFixed(1)},${Y(0)}Z`;
  });

  const valueAt = (ms: number): number | null | undefined => {
    let v: number | null | undefined;
    for (const p of pts) if (t(p.t) <= ms) v = p.total;
    return v;
  };

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < m.l || px > m.l + w) return setHover(null);
    const ms = from + ((px - m.l) / w) * (to - from);
    const v = valueAt(ms);
    const alarm = trend.alarms.find((a) => Math.abs(t(a.raisedAt) - ms) < (to - from) / 80);
    const text = `${formatTime(new Date(ms))} · NEWS2 ${v === undefined ? "no data" : v === null ? "paused" : v}${alarm ? ` · alarm raised ${formatTime(alarm.raisedAt)}` : ""}`;
    setHover({ x: px, y: v !== null && v !== undefined ? Y(v) : Y(0), text });
  };

  const ticks = hourTicks(from, to, trend.hours);
  const yTicks = Array.from({ length: yMax / 2 + 1 }, (_, i) => i * 2);
  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={`NEWS2 trend over the last ${trend.hours} hours`}>
        <rect x={m.l} y={Y(yMax)} width={w} height={Y(7) - Y(yMax)} fill="#FEF3F2" />
        <rect x={m.l} y={Y(7)} width={w} height={Y(5) - Y(7)} fill="#FFFAEB" />
        <g className="grid">
          {yTicks.map((v) => (
            <line key={v} x1={m.l} x2={m.l + w} y1={Y(v)} y2={Y(v)} />
          ))}
        </g>
        <g className="axis">
          {yTicks.map((v) => (
            <text key={v} x={m.l - 8} y={Y(v) + 4} textAnchor="end">
              {v}
            </text>
          ))}
          {ticks.map((x) =>
            X(x) < m.l + w - 36 ? (
              <text key={x} x={X(x)} y={height - 6} textAnchor="middle">
                {formatTime(new Date(x))}
              </text>
            ) : null,
          )}
          <text x={m.l + w} y={height - 6} textAnchor="end" style={{ fontWeight: 600, fill: "var(--text)" }}>
            {formatTime(trend.to)}
          </text>
        </g>
        <line x1={m.l} x2={m.l + w} y1={Y(5)} y2={Y(5)} stroke="#F79009" strokeDasharray="4 3" />
        <text x={m.l + 6} y={Y(5) - 5} fontSize="11" fill="#B54708">
          Alarm at 5
        </text>
        <path d={area} fill="#EEF4FC" opacity="0.8" />
        <path d={line} fill="none" stroke="#1F5BB5" strokeWidth="2" strokeLinejoin="round" />
        {trend.observations.map((o) => (
          <path key={o.id} d={`M${X(t(o.recordedAt))},${Y(0) - 1}l-4,7h8z`} fill="#667085" opacity={t(o.recordedAt) >= from ? 0.8 : 0}>
            <title>
              Manual observation {formatTime(o.recordedAt)} by {o.recordedBy}
            </title>
          </path>
        ))}
        {trend.alarms.map((a) => (
          <g key={a.id}>
            {t(a.raisedAt) >= from && (
              <circle cx={X(t(a.raisedAt))} cy={Y(a.triggerTotal)} r="5" fill="#fff" stroke="#F79009" strokeWidth="2">
                <title>Alarm raised {formatTime(a.raisedAt)}, NEWS2 {a.triggerTotal}</title>
              </circle>
            )}
            {a.escalatedAt && t(a.escalatedAt) >= from && (
              <>
                <line x1={X(t(a.escalatedAt))} x2={X(t(a.escalatedAt))} y1={Y(yMax)} y2={Y(0)} stroke="#D92D20" strokeWidth="1.5" />
                <circle cx={X(t(a.escalatedAt))} cy={Y(yMax)} r="4" fill="#D92D20">
                  <title>
                    Escalated {formatTime(a.escalatedAt)} to {a.escalatedTo ?? "the doctor on duty"}
                  </title>
                </circle>
              </>
            )}
            {a.acknowledgedAt && t(a.acknowledgedAt) >= from && (
              <line x1={X(t(a.acknowledgedAt))} x2={X(t(a.acknowledgedAt))} y1={Y(0)} y2={Y(0) - 10} stroke="#475467" strokeWidth="2">
                <title>
                  Acknowledged {formatTime(a.acknowledgedAt)} by {a.acknowledgedBy}
                </title>
              </line>
            )}
            {a.closedAt && t(a.closedAt) >= from && t(a.closedAt) <= to && (
              <circle cx={X(t(a.closedAt))} cy={Y(0)} r="4" fill="#079455">
                <title>
                  Closed {formatTime(a.closedAt)} by {a.closedBy}
                </title>
              </circle>
            )}
          </g>
        ))}
        {hover && (
          <>
            <line x1={hover.x} x2={hover.x} y1={Y(yMax)} y2={Y(0)} stroke="#98A2B3" strokeDasharray="2 2" />
            <circle cx={hover.x} cy={hover.y} r="4" fill="#1F5BB5" stroke="#fff" strokeWidth="2" />
          </>
        )}
      </svg>
      {hover && (
        <div className="chart-tip" style={{ left: hover.x, top: hover.y }}>
          {hover.text}
        </div>
      )}
      <div className="chart-legend">
        <span className="k">
          <svg width="18" height="8">
            <path d="M0 4h18" stroke="#1F5BB5" strokeWidth="2" />
          </svg>
          NEWS2
        </span>
        <span className="k">
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="4" fill="#fff" stroke="#F79009" strokeWidth="2" />
          </svg>
          Alarm raised
        </span>
        <span className="k">
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="4" fill="#D92D20" />
          </svg>
          Escalated
        </span>
        <span className="k">
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="4" fill="#079455" />
          </svg>
          Closed
        </span>
        <span className="k">
          <svg width="12" height="10">
            <path d="M6 1l-5 8h10z" fill="#667085" />
          </svg>
          Manual observation
        </span>
        <span className="k">
          <i style={{ display: "inline-block", width: 12, height: 12, background: "#FFFAEB", border: "1px solid #FEDF89", borderRadius: 3 }} />
          Medium band
        </span>
        <span className="k">
          <i style={{ display: "inline-block", width: 12, height: 12, background: "#FEF3F2", border: "1px solid #FDA29B", borderRadius: 3 }} />
          High band
        </span>
      </div>
    </div>
  );
}

/** The range of each vital sign that scores 0 points in NEWS2, shaded in the small charts. */
const NORMAL: Record<VitalParameter, [number, number]> = {
  respirationRate: [12, 20],
  oxygenSaturation: [96, 100],
  systolicBP: [111, 219],
  pulse: [51, 90],
  temperature: [36.1, 38.0],
};

function Mini({ points, p, from, to }: { points: TrendPoint[]; p: VitalParameter; from: number; to: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = 64;
  const [lo, hi] = NORMAL[p];
  const values = points.map((x) => x.v);
  const pad = p === "temperature" ? 0.5 : p === "oxygenSaturation" ? 2 : 6;
  const min = Math.min(lo, ...values) - pad;
  const max = Math.max(p === "systolicBP" ? 150 : hi, ...values) + pad;
  const X = (ms: number) => ((ms - from) / (to - from)) * width;
  const Y = (v: number) => height - 2 - ((v - min) / (max - min)) * (height - 4);
  let d = "";
  let prevT = 0;
  for (const pt of points) {
    const ms = t(pt.t);
    const gap = prevT && ms - prevT > (to - from) / 60;
    d += `${!d || gap ? "M" : "L"}${X(ms).toFixed(1)},${Y(pt.v).toFixed(1)}`;
    prevT = ms;
  }
  return (
    <div ref={ref}>
      <svg width={width} height={height} aria-hidden>
        <rect x="0" width={width} y={Y(Math.min(hi, max))} height={Math.max(0, Y(Math.max(lo, min)) - Y(Math.min(hi, max)))} fill="#ECFDF3" />
        <path d={d} fill="none" stroke="#344054" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** C1-F6 Each vital sign over the chosen period; the green band is the range that scores 0. */
export function VitalMultiples({ trend }: { trend: TrendDto }) {
  const from = t(trend.from);
  const to = t(trend.to);
  const order: VitalParameter[] = ["respirationRate", "oxygenSaturation", "systolicBP", "pulse", "temperature"];
  return (
    <div className="multiples">
      {order.map((p) => {
        const pts = trend.vitals[p];
        const last = pts[pts.length - 1];
        const values = pts.map((x) => x.v);
        return (
          <div key={p} className="multiple">
            <div className="head">
              <span>{PARAMETER_INFO[p].label}</span>
              <span>
                <b className="num">{last ? (p === "temperature" ? last.v.toFixed(1) : Math.round(last.v)) : "–"}</b> {PARAMETER_INFO[p].unit}
              </span>
            </div>
            {pts.length > 1 ? <Mini points={pts} p={p} from={from} to={to} /> : <div className="muted small" style={{ height: 64, display: "grid", placeItems: "center" }}>No readings</div>}
            <div className="head" style={{ marginTop: 2 }}>
              <span>
                {values.length ? `${p === "temperature" ? Math.min(...values).toFixed(1) : Math.round(Math.min(...values))} to ${p === "temperature" ? Math.max(...values).toFixed(1) : Math.round(Math.max(...values))}` : ""}
              </span>
              <span>
                0 points: {NORMAL[p][0]}
                {p === "oxygenSaturation" ? "+" : `–${NORMAL[p][1]}`}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
