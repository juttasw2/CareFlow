import { useEffect, useMemo, useState } from "react";
import { formatTime } from "../../../shared/time";
import type { AlarmDto, TileDto, WardDto } from "../../../shared/types";
import { isClinical, isNurse, useSession, useWard } from "../lib/context";
import { alarmStateLabel, alarmStory, alarmTone, band, BAND_LABEL, BAND_RANGE, missingSince, missingText, since } from "../lib/format";
import { useNow } from "../lib/live";
import { setPref, usePref } from "../lib/prefs";
import { Link, navigate, useLocation } from "../lib/router";
import { AdmitModal } from "../ui/AdmitModal";
import { useAlarmActions } from "../ui/alarm";
import { CheckInBanner } from "../ui/CheckIn";
import { Icon } from "../ui/Icon";
import { Empty, ErrorState, Loading, Req, ScoreBox } from "../ui/kit";
import { Tile, TILE_VITALS, tileRing, VitalValue } from "../ui/Tile";
import type { ColourBand } from "../../../shared/news2";
import { PARAMETER_INFO, formatValue } from "../../../shared/news2";

type Filter = "all" | "alarms" | "missing";

/** C2-F1 Ward dashboard, design D screen 1. */
export function WardPage() {
  const { user } = useSession();
  const { ward } = useWard();
  const { search } = useLocation();
  const now = useNow();
  const view = usePref("wardView");
  const [filter, setFilter] = useState<Filter>("all");
  const [admitBed, setAdmitBed] = useState<number | null | undefined>(search.get("admit") ? null : undefined);
  const nurse = isNurse(user.role);

  // Opening the overview is a view of every patient on it (C4-F4); the background reloads are not.
  useEffect(() => {
    void ward?.view();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (search.get("admit") && nurse) setAdmitBed(null);
  }, [search, nurse]);

  const data = ward?.data;
  const tiles = useMemo(() => {
    const all = data?.tiles ?? [];
    if (filter === "alarms") return all.filter((t) => t.alarm);
    if (filter === "missing") return all.filter((t) => t.score?.status === "incomplete");
    return all;
  }, [data, filter]);

  if (!ward || (!data && ward.loading)) {
    return (
      <main className="page">
        <Loading />
      </main>
    );
  }
  if (!data) return <main className="page"><ErrorState message={ward.error ?? "No data."} onRetry={() => void ward.view()} /></main>;

  const counts = {
    all: data.tiles.length,
    alarms: data.tiles.filter((t) => t.alarm).length,
    missing: data.tiles.filter((t) => t.score?.status === "incomplete").length,
  };
  const open = (t: TileDto) => navigate(`/patients/${t.admissionId}`);

  return (
    <div className="content">
      <main className="page">
        <div className="crumbs">
          <span>{data.ward.name}</span>
          <Icon name="chevronRight" size={14} />
          <span className="here">Ward overview</span>
        </div>
        <div className="page-head">
          <div>
            <div className="title-row">
              <h1>Ward overview</h1>
              <Req ids="C2-F1" />
            </div>
            <p className="lead">
              {data.tiles.length} patients in {data.ward.beds} beds. Monitors report every 5 seconds
              {data.lastReadingAt ? <>, last reading <span className="num">{formatTime(data.lastReadingAt, true)}</span>.</> : "."}
            </p>
          </div>
          <div className="actions">
            <Req ids={["C3-F4", "C1-F2"]} />
            {user.role === "head_nurse" && (
              <Link to="/report" className="btn">
                <Icon name="printer" size={18} /> Ward report
              </Link>
            )}
            {nurse && (
              <button className="btn primary" onClick={() => setAdmitBed(null)} disabled={data.freeBeds.length === 0}>
                <Icon name="plus" size={18} /> Admit patient
              </button>
            )}
          </div>
        </div>

        <CheckInBanner purpose="ward" />
        {!data.doctorOnDuty && (
          <div className="banner orange">
            <span className="icon">
              <Icon name="alert" size={18} />
            </span>
            <div className="body">
              <b>No doctor checked in for this shift <Req ids="C2-F4" /></b>
              <p>Escalations wait until a doctor checks in. Call the doctor on duty by phone if an alarm needs a doctor now.</p>
            </div>
          </div>
        )}

        <div className="tabs" role="tablist">
          {(
            [
              ["all", "All patients", counts.all],
              ["alarms", "Active alarms", counts.alarms],
              ["missing", "Values missing", counts.missing],
            ] as const
          ).map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
              {label} <span className="n">{n}</span>
            </button>
          ))}
          <div className="tail">
            <span className="btn sm" style={{ cursor: "default" }} title="C2-F1: highest score first">
              <Icon name="sort" size={16} /> NEWS2, highest first
            </span>
            <div className="segmented" role="group" aria-label="View">
              <button className={view === "tiles" ? "on" : ""} onClick={() => setPref("wardView", "tiles")} aria-label="Tiles" title="Tiles">
                <Icon name="grid" size={16} />
              </button>
              <button className={view === "list" ? "on" : ""} onClick={() => setPref("wardView", "list")} aria-label="List" title="List">
                <Icon name="list" size={16} />
              </button>
            </div>
          </div>
        </div>

        {tiles.length === 0 ? (
          <div className="card">
            <Empty icon={filter === "all" ? "bed" : "checkCircle"} title={filter === "all" ? "No patients on the ward" : filter === "alarms" ? "No active alarms" : "No missing values"}>
              {filter === "all" && nurse && <p>Admit a patient to a free bed to start monitoring.</p>}
            </Empty>
          </div>
        ) : view === "tiles" ? (
          <div className="tiles">
            {tiles.map((t) => (
              <Tile key={t.admissionId} tile={t} now={now} onOpen={() => open(t)} />
            ))}
          </div>
        ) : (
          <WardTable tiles={tiles} now={now} onOpen={open} />
        )}

        {filter === "all" && data.freeBeds.length > 0 && (
          <section style={{ marginTop: 20 }}>
            <div className="row" style={{ marginBottom: 8 }}>
              <h3>Free beds</h3>
              <span className="muted small">{data.freeBeds.length}</span>
              <Req ids="C1-F2" />
            </div>
            <div className="free-beds">
              {data.freeBeds.map((b) => (
                <button key={b} className="free-bed" disabled={!nurse} onClick={() => setAdmitBed(b)} title={nurse ? `Admit a patient to bed ${b}` : undefined}>
                  {nurse && <Icon name="plus" size={14} />}Bed {b}
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="legend" style={{ marginTop: 20 }}>
          {(["low", "red-score", "medium", "high", "none"] as ColourBand[]).map((b) => (
            <span key={b}>
              <i className={b} />
              {BAND_RANGE[b]}
            </span>
          ))}
          <Req ids={["C1-F5", "C1-F6"]} />
        </div>

        <div className="rail inline">
          <AlarmRail data={data} now={now} />
        </div>
      </main>
      <aside className="rail" aria-label="Alarms">
        <AlarmRail data={data} now={now} />
      </aside>
      {admitBed !== undefined && nurse && (
        <AdmitModal
          freeBeds={data.freeBeds}
          bed={admitBed}
          onClose={() => {
            setAdmitBed(undefined);
            if (search.get("admit")) navigate("/ward", { replace: true });
          }}
        />
      )}
    </div>
  );
}

/** List view of the ward: one row per patient with the hourly NEWS2 of the last 6 hours (direction C). */
function WardTable({ tiles, now, onOpen }: { tiles: TileDto[]; now: Date; onOpen: (t: TileDto) => void }) {
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Bed</th>
            <th>Patient</th>
            <th>NEWS2</th>
            <th>Last 6 h, hourly highest</th>
            <th>Scoring parameters</th>
            {TILE_VITALS.map((v) => (
              <th key={v.p} className="r">
                {v.label}
              </th>
            ))}
            <th>Alarm</th>
          </tr>
        </thead>
        <tbody>
          {tiles.map((t) => {
            const scoring = (t.score?.parameters ?? []).filter((p) => (p.points ?? 0) > 0);
            return (
              <tr key={t.admissionId} className={`click${tileRing(t) ? " ring" : ""}`} onClick={() => onOpen(t)}>
                <td className="strong num" style={{ fontSize: 16 }}>
                  {t.bed}
                </td>
                <td>
                  <b>{t.patient.displayName}</b>
                  <span className="sub">
                    {t.patient.age} y · {t.monitor?.serialNumber ?? "no monitor"}
                  </span>
                </td>
                <td>
                  <div className="row">
                    <ScoreBox score={t.score} size="sm" />
                    <span>{BAND_LABEL[band(t.score)]}</span>
                  </div>
                </td>
                <td>
                  <div className="row num" style={{ gap: 4 }}>
                    {t.history.map((h, i) => (
                      <span key={i} className={`pts${h !== null && h >= 7 ? " p3" : h !== null && h >= 5 ? " p2" : ""}`} style={{ minWidth: 24 }}>
                        {h ?? "–"}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="small">
                  {t.score?.status === "incomplete"
                    ? missingText(t.score, now)
                    : scoring.length
                      ? scoring.map((p) => `${PARAMETER_INFO[p.parameter].short} ${formatValue(p)}`).join(" · ")
                      : "None"}
                </td>
                {TILE_VITALS.map((v) => (
                  <td key={v.p} className="r">
                    <VitalValue tile={t} p={v.p} />
                  </td>
                ))}
                <td>{t.alarm ? <span className={`pill ${alarmTone(t.alarm)}`}>{alarmStateLabel(t.alarm)}</span> : <span className="muted">–</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Right-hand alarms panel (C2-F2 to C2-F5) and patients whose score is paused. */
function AlarmRail({ data, now }: { data: WardDto; now: Date }) {
  const { user } = useSession();
  const actions = useAlarmActions();
  const missing = data.tiles.filter((t) => t.score?.status === "incomplete");
  const total = data.openAlarms.length + missing.length;
  const tileOf = (a: AlarmDto) => data.tiles.find((t) => t.admissionId === a.admissionId);
  return (
    <>
      <div className="rail-head">
        <h2>Alarms</h2>
        <Req ids={["C2-F2", "C2-F3", "C2-F4", "C2-F5"]} label="C2-F2 to F5" />
        <span className="muted small">{data.openAlarms.length} active</span>
      </div>
      {total === 0 && (
        <div className="card">
          <Empty icon="checkCircle" title="No active alarms">
            <p className="small">Alarms appear here at NEWS2 5 or more, or with a red score.</p>
          </Empty>
        </div>
      )}
      {data.openAlarms.map((a) => {
        const tone = alarmTone(a);
        const tile = tileOf(a);
        return (
          <article key={a.id} className={`alarm-card${tone === "red" ? " red" : tone === "orange" ? " orange" : ""}`}>
            <div className="top">
              <span className={`pill ${tone}`}>{alarmStateLabel(a)}</span>
              <span className="num">{since(a.raisedAt, now)}</span>
            </div>
            <div className="who">
              Bed {a.bed}, {a.patientName}
            </div>
            <p>{alarmStory(a, user.displayName)}</p>
            {tile?.score?.status === "complete" && tile.score.total !== a.triggerTotal && (
              <p className="small">
                NEWS2 now <b>{tile.score.total}</b>.
              </p>
            )}
            <div className="btns">
              {!a.acknowledgedAt && isNurse(user.role) && (
                <button className="btn sm primary" disabled={actions.busy === a.id} onClick={() => void actions.acknowledge(a)}>
                  Acknowledge
                </button>
              )}
              {a.state !== "raised" && isClinical(user.role) && (a.acknowledgedAt || !isNurse(user.role)) && (
                <button className="btn sm" onClick={() => actions.close(a)}>
                  Close with note
                </button>
              )}
              <Link to={`/patients/${a.admissionId}`} className="btn sm">
                Open
              </Link>
            </div>
          </article>
        );
      })}
      {missing.map((t) => (
        <article key={t.admissionId} className="alarm-card">
          <div className="top">
            <span className="pill yellow">Value missing</span>
            <span className="num">{since(missingSince(t.score!), now)}</span>
          </div>
          <div className="who">
            Bed {t.bed}, {t.patient.displayName}
          </div>
          <p>
            {missingText(t.score!, now)}. NEWS2 is paused for this patient until the value comes in again. <Req ids="C1-F5" />
          </p>
          <div className="btns">
            <Link to={`/patients/${t.admissionId}`} className="btn sm">
              Open patient
            </Link>
          </div>
        </article>
      ))}
      <div className="row between small" style={{ marginTop: 4 }}>
        <span className="muted">Closed this shift: {data.closedThisShift}</span>
        <Link to="/alarms?scope=shift" className="strong">
          View history
        </Link>
      </div>
      {actions.dialog}
    </>
  );
}
