import type { NewsParameter } from "../../../shared/news2";
import { formatTime } from "../../../shared/time";
import type { TileDto } from "../../../shared/types";
import { band, BAND_LABEL, missingText, oxygenText, param } from "../lib/format";
import { Icon } from "./Icon";
import { ScoreBox, Sparkline } from "./kit";

export const TILE_VITALS: { p: NewsParameter; label: string }[] = [
  { p: "oxygenSaturation", label: "SpO₂" },
  { p: "respirationRate", label: "RR" },
  { p: "pulse", label: "HR" },
  { p: "systolicBP", label: "BP" },
];

export function VitalValue({ tile, p }: { tile: Pick<TileDto, "score">; p: NewsParameter }) {
  const x = param(tile.score, p);
  if (!x || x.value === null) return <span className="v missing">–</span>;
  const pts = x.points ?? 0;
  const text = typeof x.value === "number" ? (p === "temperature" ? x.value.toFixed(1) : String(x.value)) : String(x.value);
  return <span className={`v num${x.points === null ? " missing" : pts > 0 ? ` p${pts}` : ""}`}>{text}</span>;
}

export function tileRing(t: TileDto): string {
  const a = t.alarm;
  if (!a) return "";
  if (!a.acknowledgedAt && (a.state === "escalated" || a.priority === "high")) return " alarm-escalated";
  if (a.state === "raised") return " alarm-raised";
  return "";
}

function scoreCaption(t: TileDto, now: Date): string {
  const s = t.score;
  if (!s) return "Waiting for values";
  if (s.status === "not-applicable") return s.notApplicableReason?.replace("NEWS2 is not used ", "Not used ") ?? "Not applicable";
  if (s.status === "incomplete") return "Value missing";
  if (!t.bandSince) return "";
  const hours = (now.getTime() - new Date(t.bandSince).getTime()) / 3_600_000;
  return s.band === "low" && hours >= 1 ? "No change" : `Since ${formatTime(t.bandSince)}`;
}

/** Patient tile of the ward overview (C2-F1): band colour, score, 6-hour trend and the four key vital signs. */
export function Tile({ tile: t, now, onOpen }: { tile: TileDto; now: Date; onOpen: () => void }) {
  const b = band(t.score);
  const a = t.alarm;
  let foot = <>No active alarm</>;
  let footTone = "";
  if (a && a.state === "escalated" && !a.acknowledgedAt) {
    footTone = " red";
    foot = (
      <>
        <Icon name="alert" size={14} /> Escalated to doctor {formatTime(a.escalatedAt)}
      </>
    );
  } else if (a && a.state === "raised") {
    footTone = a.priority === "high" ? " red" : " orange";
    foot = (
      <>
        <Icon name="bell" size={14} /> New alarm {formatTime(a.raisedAt)}
        {a.escalationDueAt && <>, to doctor {formatTime(a.escalationDueAt)}</>}
      </>
    );
  } else if (a) {
    foot = (
      <>
        <Icon name="checkCircle" size={14} /> Acknowledged {formatTime(a.acknowledgedAt)}
        {a.escalatedAt && ", doctor informed"}
      </>
    );
  } else if (t.score?.status === "incomplete") {
    footTone = " orange";
    foot = (
      <>
        <Icon name="clock" size={14} /> {missingText(t.score, now)}
      </>
    );
  } else if (!t.monitor) {
    footTone = " orange";
    foot = (
      <>
        <Icon name="wifiOff" size={14} /> No monitor assigned
      </>
    );
  }
  const live = t.monitor?.live;
  return (
    <button className={`tile${tileRing(t)}`} onClick={onOpen} aria-label={`Bed ${t.bed}, ${t.patient.displayName}, NEWS2 ${t.score?.total ?? "paused"}`}>
      <div className="tile-top">
        <span>Bed {t.bed}</span>
        {t.monitor ? (
          <span className={`mon ${live ? "live" : "stale"}`} title={live ? "Monitor sending" : "No reading in the last 30 seconds"}>
            <Icon name="activity" size={14} />
            {t.monitor.serialNumber}
          </span>
        ) : (
          <span className="mon stale">No monitor</span>
        )}
      </div>
      <div>
        <div className="tile-name">{t.patient.displayName}</div>
        <div className="tile-sub">
          {t.patient.age} y, {oxygenText(t)}
          {t.patient.pregnant && ", pregnant"}
        </div>
      </div>
      <div className="tile-score">
        <ScoreBox score={t.score} />
        <div className="what">
          <b>{BAND_LABEL[b]}</b>
          <span>{scoreCaption(t, now)}</span>
        </div>
        <Sparkline values={t.history} tone={b} />
      </div>
      <div className="tile-vitals">
        {TILE_VITALS.map((v) => (
          <div key={v.p}>
            <span className="k">{v.label}</span>
            <VitalValue tile={t} p={v.p} />
          </div>
        ))}
      </div>
      <div className={`tile-foot${footTone}`}>{foot}</div>
    </button>
  );
}
