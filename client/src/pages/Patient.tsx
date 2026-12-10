import { useEffect, useState } from "react";
import { CONSCIOUSNESS_LABEL, formatValue, NEWS_PARAMETERS, PARAMETER_INFO, RESPONSE, type Consciousness } from "../../../shared/news2";
import { formatDateTime, formatPlainDate, formatTime } from "../../../shared/time";
import type { ActivityDto, AdmissionDetailDto, AlarmDto, FreeMonitorDto, ManualObservationDto, NoteDto, TrendDto } from "../../../shared/types";
import { api, errorText, post, put } from "../lib/api";
import { isClinical, isNurse, useSession, useWard } from "../lib/context";
import { alarmStateLabel, alarmStory, alarmTone, band, BAND_LABEL, groupNumber, missingText, since, triggerText } from "../lib/format";
import { serverNow, useNow, useResource } from "../lib/live";
import { Link, navigate } from "../lib/router";
import { useAlarmActions } from "../ui/alarm";
import { TrendChart, VitalMultiples } from "../ui/charts";
import { Icon, type IconName } from "../ui/Icon";
import { AlarmPill, BandChip, Empty, ErrorState, Loading, MenuButton, Modal, PriorityPill, Req, ScoreBox, useToast } from "../ui/kit";

type Tab = "overview" | "observations" | "notes" | "alarms";

/** Patient record, design D screen 2: identity only (C5-NF3), NEWS2 breakdown (C1-F5), trend (C1-F6), activity. */
export function PatientPage({ admissionId }: { admissionId: string }) {
  const { user } = useSession();
  const res = useResource<AdmissionDetailDto>(`/admissions/${admissionId}`, [`admission:${admissionId}`, "ward", "readings"]);
  const [tab, setTab] = useState<Tab>("overview");
  const [openedAt] = useState(() => serverNow());
  const [dialog, setDialog] = useState<"observation" | "discharge" | "monitor" | null>(null);
  const actions = useAlarmActions(() => void res.refresh());
  const now = useNow();
  const nurse = isNurse(user.role);

  if (res.loading && !res.data) {
    return (
      <main className="page">
        <Loading rows={4} />
      </main>
    );
  }
  if (!res.data) {
    return (
      <main className="page">
        <ErrorState message={res.error ?? "Not found."} onRetry={() => void res.view()} />
      </main>
    );
  }
  const d = res.data;
  const discharged = !!d.dischargedAt;
  const alarm = d.alarm;

  return (
    <main className="page">
      <div className="crumbs">
        <span>Cardiology</span>
        <Icon name="chevronRight" size={14} />
        <Link to="/ward">Ward overview</Link>
        <Icon name="chevronRight" size={14} />
        <span className="here">Bed {d.bed}</span>
      </div>

      <section className="card patient-head">
        <div className="name-row">
          <h1>{d.patient.displayName}</h1>
          <BandChip score={d.score} />
          {d.patient.pregnant && <span className="pill plain orange">Pregnant</span>}
          {discharged && <span className="pill gray plain">Discharged</span>}
          <Req ids="C5-NF3" />
        </div>
        <div className="facts">
          <span>
            Born<b>{formatPlainDate(d.dateOfBirth)}</b> ({d.patient.age} y)
          </span>
          <span>
            Patient no.<b className="num">{groupNumber(d.patientNumber)}</b>
          </span>
          <span>
            Bed<b>{d.bed}, ward 3B</b>
          </span>
          <span>
            Admitted<b>{formatDateTime(d.admittedAt)}</b>
          </span>
          {discharged && (
            <span>
              Discharged<b>{formatDateTime(d.dischargedAt!)}</b>
            </span>
          )}
        </div>
        {!discharged && (
          <div className="actions">
            {nurse && (
              <>
                <Req ids="C1-F4" />
                <button className="btn" onClick={() => setDialog("observation")}>
                  <Icon name="plus" size={18} /> Add observation
                </button>
              </>
            )}
            <MenuButton
              items={[
                { label: "Change monitor", icon: "monitor", onClick: () => setDialog("monitor"), hidden: !nurse },
                { label: "Discharge patient", icon: "logout", onClick: () => setDialog("discharge"), danger: true, hidden: !nurse },
                { label: "Print", icon: "printer", onClick: () => window.print() },
              ]}
            />
          </div>
        )}
      </section>

      {alarm && <AlarmBanner alarm={alarm} now={now} actions={actions} canAck={nurse} canClose={isClinical(user.role)} viewer={user.displayName} />}

      <div className="tabs" role="tablist">
        {(
          [
            ["overview", "Overview", null],
            ["observations", "Observations", d.observations.length],
            ["notes", "Notes", d.notes.length],
            ["alarms", "Alarm history", d.alarms.length],
          ] as const
        ).map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
            {n !== null && <span className="n">{n}</span>}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview d={d} now={now} onNote={() => void res.refresh()} canNote={!discharged && isClinical(user.role)} />}
      {tab === "observations" && <Observations list={d.observations} onAdd={nurse && !discharged ? () => setDialog("observation") : undefined} />}
      {tab === "notes" && <Notes notes={d.notes} admissionId={d.admissionId} canNote={!discharged && isClinical(user.role)} onSaved={() => void res.refresh()} />}
      {tab === "alarms" && <AlarmHistory alarms={d.alarms} />}

      <p className="access-foot">
        <Icon name="lock" size={14} /> You opened this record at {formatTime(openedAt)}. Every opening is written to the access log. <Req ids="C4-F4" />
      </p>

      {dialog === "observation" && <ObservationModal d={d} onClose={() => setDialog(null)} onSaved={() => (setDialog(null), void res.refresh())} />}
      {dialog === "discharge" && <DischargeModal d={d} onClose={() => setDialog(null)} />}
      {dialog === "monitor" && (
        <MonitorModal d={d} onClose={() => setDialog(null)} onSaved={() => (setDialog(null), void res.refresh())} onDischarge={() => setDialog("discharge")} />
      )}
      {actions.dialog}
    </main>
  );
}

function AlarmBanner({
  alarm: a, now, actions, canAck, canClose, viewer,
}: {
  alarm: AlarmDto;
  now: Date;
  actions: ReturnType<typeof useAlarmActions>;
  canAck: boolean;
  canClose: boolean;
  viewer: string;
}) {
  const tone = alarmTone(a);
  const title =
    a.state === "escalated"
      ? a.escalatedTo
        ? `Alarm escalated to ${a.escalatedTo} at ${formatTime(a.escalatedAt)}`
        : "Alarm escalated, no doctor checked in"
      : a.state === "raised"
        ? `${a.priority === "high" ? "High priority alarm" : "Alarm"}: ${triggerText(a)}`
        : `Alarm acknowledged at ${formatTime(a.acknowledgedAt)}`;
  const due = a.escalationDueAt && !a.acknowledgedAt && !a.escalatedAt ? new Date(a.escalationDueAt).getTime() - now.getTime() : null;
  return (
    <div className={`banner ${tone === "gray" ? "" : tone}`} role={tone === "red" ? "alert" : undefined}>
      <span className="icon">
        <Icon name={tone === "gray" ? "checkCircle" : "alert"} size={18} />
      </span>
      <div className="body">
        <b>
          {title} <Req ids={["C2-F3", "C2-F4"]} />
        </b>
        <p>{alarmStory(a, viewer)}</p>
        {due !== null && due > 0 && (
          <p className="strong num">
            Escalates to the doctor in {Math.floor(due / 60_000)}:{String(Math.floor((due % 60_000) / 1000)).padStart(2, "0")} unless acknowledged.
          </p>
        )}
      </div>
      <div className="btns">
        {canAck && !a.acknowledgedAt && (
          <button className={`btn ${tone === "red" ? "danger" : "primary"}`} disabled={actions.busy === a.id} onClick={() => void actions.acknowledge(a)}>
            Acknowledge alarm
          </button>
        )}
        {canClose && a.state !== "raised" && (a.acknowledgedAt || !canAck) && (
          <button className="btn" onClick={() => actions.close(a)}>
            Close with note
          </button>
        )}
      </div>
    </div>
  );
}

function Overview({ d, now, onNote, canNote }: { d: AdmissionDetailDto; now: Date; onNote: () => void; canNote: boolean }) {
  return (
    <div className="grid-2">
      <div className="stack">
        <News2Card d={d} now={now} />
        <MonitorCard d={d} now={now} />
      </div>
      <div className="stack">
        <TrendCard d={d} />
        <ActivityCard d={d} onNote={onNote} canNote={canNote} />
      </div>
    </div>
  );
}

function News2Card({ d, now }: { d: AdmissionDetailDto; now: Date }) {
  const s = d.score;
  const b = band(s);
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          NEWS2 <Req ids="C1-F5" />
        </h2>
        <span className="small muted">{s ? `Calculated ${formatTime(s.calculatedAt)}` : "No values yet"}</span>
      </div>
      <div className="news-head">
        <ScoreBox score={s} size="lg" />
        <div>
          <b>{s?.status === "complete" ? (s.redScore && s.risk === "low" ? "Low, with a red score" : BAND_LABEL[b]) : s?.status === "not-applicable" ? "Not applicable" : "Paused"}</b>
          <p>
            {s?.status === "not-applicable"
              ? `${s.notApplicableReason}. The vital signs are still shown.`
              : s?.status === "incomplete"
                ? `${missingText(s, now)}. The score resumes as soon as all seven values are available.`
                : RESPONSE[b]}
          </p>
        </div>
      </div>
      <table className="table param-table">
        <thead>
          <tr>
            <th>Parameter</th>
            <th className="r">Value</th>
            <th className="r">Points</th>
          </tr>
        </thead>
        <tbody>
          {NEWS_PARAMETERS.map((p) => {
            const x = s?.parameters.find((q) => q.parameter === p);
            const missing = !x || x.points === null;
            const info = PARAMETER_INFO[p];
            const src =
              x?.source === "manual"
                ? d.manual
                  ? `Manual, ${d.manual.recordedBy.replace(/^(\S)\S*\s/, "$1. ")} ${formatTime(d.manual.recordedAt)}`
                  : "Manual, not entered"
                : missing && x?.at
                  ? `Monitor, last ${formatTime(x.at)} (${since(x.at, now)} ago)`
                  : missing
                    ? "Monitor, no reading"
                    : "Monitor";
            return (
              <tr key={p} className={missing ? "missing" : ""}>
                <td>
                  {info.label}
                  <span className="src">{src}</span>
                </td>
                <td className="val">
                  {x && x.value !== null ? (
                    <>
                      <span className={(x.points ?? 0) > 0 ? "strong" : ""}>{formatValue(x)}</span>
                      {info.unit && typeof x.value === "number" && <span className="unit">{info.unit}</span>}
                    </>
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
                <td className="r">
                  <span className={`pts${x?.points ? ` p${x.points}` : ""}`}>{missing ? "–" : x!.points}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Total</td>
            <td className="r">
              <ScoreBox score={s} size="sm" />
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

function MonitorCard({ d, now }: { d: AdmissionDetailDto; now: Date }) {
  const m = d.monitor;
  const lastObs = d.manual;
  const nextRound = lastObs && d.score?.risk ? new Date(new Date(lastObs.recordedAt).getTime() + (d.score.risk === "low" ? 4 : 1) * 3_600_000) : null;
  return (
    <section className="card monitor-card">
      <span className={`icon${m?.live ? "" : " off"}`}>
        <Icon name={m?.live ? "activity" : "wifiOff"} size={18} />
      </span>
      <div>
        <b>{m ? `Monitor ${m.serialNumber} ${m.live ? "connected" : "not sending"}` : d.dischargedAt ? "Monitor removed at discharge" : "No monitor assigned"}</b>
        <p className="small muted">
          {m?.lastReadingAt ? <>Last reading <span className="num">{formatTime(m.lastReadingAt, true)}</span> ({since(m.lastReadingAt, now)} ago). </> : null}
          {nextRound && !d.dischargedAt && <>Next manual round due {formatTime(nextRound)}.</>}
        </p>
      </div>
    </section>
  );
}

function TrendCard({ d }: { d: AdmissionDetailDto }) {
  const [hours, setHours] = useState(6);
  const [mode, setMode] = useState<"news2" | "vitals">("news2");
  const trend = useResource<TrendDto>(`/admissions/${d.admissionId}/trend?hours=${hours}`, [`admission:${d.admissionId}`, "readings"]);
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {mode === "news2" ? "NEWS2 trend" : "Vital signs"} <Req ids="C1-F6" />
        </h2>
        <div className="segmented" role="group" aria-label="Chart">
          <button className={mode === "news2" ? "on" : ""} onClick={() => setMode("news2")}>
            NEWS2
          </button>
          <button className={mode === "vitals" ? "on" : ""} onClick={() => setMode("vitals")}>
            Vital signs
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Period">
          {[6, 12, 24].map((h) => (
            <button key={h} className={hours === h ? "on" : ""} onClick={() => setHours(h)}>
              {h} h
            </button>
          ))}
        </div>
      </div>
      <div className="card-body">
        {!trend.data ? (
          <div className="skeleton" style={{ height: 230 }} />
        ) : mode === "news2" ? (
          <TrendChart trend={trend.data} />
        ) : (
          <VitalMultiples trend={trend.data} />
        )}
      </div>
    </section>
  );
}

const ACTIVITY_ICON: Record<ActivityDto["kind"], { icon: IconName; tone: string }> = {
  admission: { icon: "userPlus", tone: "blue" },
  observation: { icon: "check", tone: "green" },
  note: { icon: "pencil", tone: "" },
  alarm: { icon: "bell", tone: "orange" },
  priority: { icon: "alert", tone: "red" },
  acknowledged: { icon: "checkCircle", tone: "" },
  escalated: { icon: "phone", tone: "red" },
  closed: { icon: "checkCircle", tone: "green" },
  monitor: { icon: "activity", tone: "blue" },
  discharge: { icon: "logout", tone: "" },
};

function ActivityCard({ d, onNote, canNote }: { d: AdmissionDetailDto; onNote: () => void; canNote: boolean }) {
  const [all, setAll] = useState(false);
  const from = serverNow().getTime() - 12 * 3_600_000;
  const recent = d.activity.filter((a) => new Date(a.at).getTime() >= from);
  const shown = all || recent.length < 3 ? d.activity : recent;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Activity</h2>
        {d.activity.length > shown.length || all ? (
          <button className="link-btn small" onClick={() => setAll((x) => !x)}>
            {all ? "Last 12 hours" : "Full history"}
          </button>
        ) : null}
      </div>
      <ul className="feed">
        {shown.slice(0, all ? undefined : 8).map((a, i) => {
          const ic = ACTIVITY_ICON[a.kind];
          return (
            <li key={`${a.kind}-${a.at}-${i}`}>
              <span className={`ic ${ic.tone}`}>
                <Icon name={ic.icon} size={15} />
              </span>
              <div className="body">
                <b>{a.title}</b>
                {a.text && <p>{a.text}</p>}
              </div>
              <time className="num" dateTime={a.at} title={formatDateTime(a.at)}>
                {formatTime(a.at)}
              </time>
            </li>
          );
        })}
      </ul>
      {canNote && <NoteForm admissionId={d.admissionId} onSaved={onNote} />}
    </section>
  );
}

function NoteForm({ admissionId, onSaved }: { admissionId: string; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await post<NoteDto>(`/admissions/${admissionId}/notes`, { text: text.trim() });
      setText("");
      toast({ title: "Note saved", text: "It is part of the handover summary.", kind: "success" });
      onSaved();
    } catch (err) {
      toast({ title: "Note not saved", text: errorText(err), kind: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="note-form" onSubmit={(e) => (e.preventDefault(), void save())}>
      <input className="input" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Add a note for this shift" aria-label="Note" />
      <button className="btn" disabled={busy || !text.trim()}>
        Save note
      </button>
    </form>
  );
}

function Observations({ list, onAdd }: { list: ManualObservationDto[]; onAdd?: () => void }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          Manual observations <Req ids="C1-F4" />
        </h2>
        {onAdd && (
          <button className="btn sm primary" onClick={onAdd}>
            <Icon name="plus" size={16} /> Add observation
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <Empty icon="clipboard" title="No manual observation yet">
          <p>NEWS2 needs consciousness and oxygen from a nurse.</p>
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Consciousness (ACVPU)</th>
                <th>Breathing</th>
                <th>Entered by</th>
              </tr>
            </thead>
            <tbody>
              {list.map((o, i) => (
                <tr key={o.id}>
                  <td className="num">
                    {formatDateTime(o.recordedAt)}
                    {i === 0 && <span className="sub">Current value</span>}
                  </td>
                  <td>
                    {CONSCIOUSNESS_LABEL[o.consciousness]} <span className={`pts${o.consciousness === "alert" ? "" : " p3"}`}>{o.consciousness === "alert" ? 0 : 3}</span>
                  </td>
                  <td>
                    {o.supplementalOxygen ? "Supplemental oxygen" : "Room air"} <span className={`pts${o.supplementalOxygen ? " p2" : ""}`}>{o.supplementalOxygen ? 2 : 0}</span>
                  </td>
                  <td>{o.recordedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Notes({ notes, admissionId, canNote, onSaved }: { notes: NoteDto[]; admissionId: string; canNote: boolean; onSaved: () => void }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>Notes</h2>
      </div>
      {notes.length === 0 && <Empty icon="note" title="No notes yet" />}
      <ul className="feed">
        {notes.map((n) => (
          <li key={n.id}>
            <span className="ic">
              <Icon name="pencil" size={15} />
            </span>
            <div className="body">
              <b>{n.author}</b>
              <p>{n.text}</p>
            </div>
            <time className="num">{formatDateTime(n.createdAt)}</time>
          </li>
        ))}
      </ul>
      {canNote && <NoteForm admissionId={admissionId} onSaved={onSaved} />}
    </section>
  );
}

function AlarmHistory({ alarms }: { alarms: AlarmDto[] }) {
  if (alarms.length === 0) {
    return (
      <div className="card">
        <Empty icon="bell" title="No alarms during this admission" />
      </div>
    );
  }
  return (
    <section className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Raised</th>
            <th>Trigger</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Response</th>
            <th>Closing note</th>
          </tr>
        </thead>
        <tbody>
          {alarms.map((a) => (
            <tr key={a.id}>
              <td className="num nowrap">{formatDateTime(a.raisedAt)}</td>
              <td>
                {a.triggerTotal >= 5 ? `NEWS2 ${a.triggerTotal}` : `Red score (NEWS2 ${a.triggerTotal})`}
                <span className="sub">{a.triggerSummary}</span>
              </td>
              <td>
                <PriorityPill priority={a.priority} />
              </td>
              <td>
                <AlarmPill alarm={a} />
              </td>
              <td className="small">
                {a.acknowledgedAt && <div>Acknowledged {formatTime(a.acknowledgedAt)}, {a.acknowledgedBy}</div>}
                {a.escalatedAt && <div>Escalated {formatTime(a.escalatedAt)}{a.escalatedTo ? `, ${a.escalatedTo}` : ""}</div>}
                {a.closedAt && <div>Closed {formatTime(a.closedAt)}, {a.closedBy}</div>}
              </td>
              <td className="small" style={{ maxWidth: 320 }}>
                {a.closingNote ?? <span className="muted">{alarmStateLabel(a)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const ACVPU: Consciousness[] = ["alert", "confusion", "voice", "pain", "unresponsive"];

/** C1-F4 Enter manual observations: valid until changed, every change recalculates NEWS2. */
function ObservationModal({ d, onClose, onSaved }: { d: AdmissionDetailDto; onClose: () => void; onSaved: () => void }) {
  const [c, setC] = useState<Consciousness>(d.manual?.consciousness ?? "alert");
  const [o, setO] = useState<boolean>(d.manual?.supplementalOxygen ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const { ward } = useWard();
  const save = async () => {
    setBusy(true);
    try {
      await post(`/admissions/${d.admissionId}/observations`, { consciousness: c, supplementalOxygen: o });
      toast({ title: `Observation saved, bed ${d.bed}`, text: "NEWS2 was recalculated.", kind: "success" });
      void ward?.refresh();
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const before = d.manual ? (d.manual.consciousness === "alert" ? 0 : 3) + (d.manual.supplementalOxygen ? 2 : 0) : null;
  const after = (c === "alert" ? 0 : 3) + (o ? 2 : 0);
  const delta = before === null ? null : after - before;
  return (
    <Modal
      icon="clipboard"
      title={
        <span className="row">
          Observation, bed {d.bed} <Req ids="C1-F4" />
        </span>
      }
      description={`${d.patient.displayName}. The values stay valid until a nurse changes them.`}
      onClose={onClose}
      footer={
        <>
          <span className="left small muted">
            {delta === null ? "First observation" : delta === 0 ? "No change in points" : `${delta > 0 ? "+" : ""}${delta} points for NEWS2`}
          </span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            Save observation
          </button>
        </>
      }
    >
      {error && <div className="form-error">{error}</div>}
      <div className="field">
        <span className="label">Consciousness (ACVPU)</span>
        <span className="help">
          ACVPU is one scale: choose the level that describes the patient's response best. A patient who is newly confused and responds only
          to pain is recorded as Pain. Every level except Alert scores 3 points, so a second level would not change NEWS2.
        </span>
        <div className="choice-row">
          {ACVPU.map((x) => (
            <label key={x} className={`choice${c === x ? " on" : ""}`}>
              <input type="radio" name="acvpu" checked={c === x} onChange={() => setC(x)} />
              {CONSCIOUSNESS_LABEL[x]} <span className="pts">{x === "alert" ? 0 : 3}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="label">Breathing</span>
        <div className="choice-row">
          {[false, true].map((v) => (
            <label key={String(v)} className={`choice${o === v ? " on" : ""}`}>
              <input type="radio" name="oxygen" checked={o === v} onChange={() => setO(v)} />
              {v ? "Supplemental oxygen" : "Room air"} <span className="pts">{v ? 2 : 0}</span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function DischargeModal({ d, onClose }: { d: AdmissionDetailDto; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { ward } = useWard();
  const go = async () => {
    setBusy(true);
    try {
      await post(`/admissions/${d.admissionId}/discharge`);
      toast({ title: `${d.patient.displayName} discharged`, text: `Bed ${d.bed} and monitor ${d.monitor?.serialNumber ?? ""} are free again.`, kind: "success" });
      void ward?.refresh();
      navigate("/ward");
    } catch (err) {
      toast({ title: "Discharge failed", text: errorText(err), kind: "error" });
      setBusy(false);
    }
  };
  return (
    <Modal
      icon="logout"
      tone="red"
      title={`Discharge ${d.patient.displayName}?`}
      description={`Ends the admission in bed ${d.bed} and frees the monitor. ${d.alarm ? "The open alarm is closed with an automatic note. " : ""}The record stays available in the access log.`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn danger" onClick={go} disabled={busy}>
            Discharge
          </button>
        </>
      }
    />
  );
}

function MonitorModal({ d, onClose, onSaved, onDischarge }: { d: AdmissionDetailDto; onClose: () => void; onSaved: () => void; onDischarge: () => void }) {
  const [free, setFree] = useState<FreeMonitorDto[] | null>(null);
  const [id, setId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    api<FreeMonitorDto[]>("/monitors/free").then((m) => (setFree(m), setId(m[0]?.id ?? ""))).catch((e) => setError(errorText(e)));
  }, []);
  const save = async (monitorId: string | null) => {
    try {
      await put(`/admissions/${d.admissionId}/monitor`, { monitorId });
      toast({ title: monitorId ? "Monitor changed" : "Monitor removed", kind: "success" });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Modal
      icon="monitor"
      title={
        <span className="row">
          Change monitor, bed {d.bed} <Req ids="C1-F2" />
        </span>
      }
      description={d.monitor ? `Now: ${d.monitor.serialNumber}. A monitor belongs to one admission at a time.` : "No monitor assigned."}
      onClose={onClose}
      footer={
        <>
          {d.monitor && (
            <button className="btn ghost left" onClick={() => void save(null)}>
              Remove monitor
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!id} onClick={() => void save(id)}>
            Assign
          </button>
        </>
      }
    >
      {error && <div className="form-error">{error}</div>}
      {d.monitor && (
        <p className="small muted">
          Removing the monitor keeps the patient on the ward without vital signs, for example during an examination elsewhere. The tile
          shows "No monitor" with the last values, and NEWS2 pauses once they are older than 15 minutes. If the patient leaves the ward,{" "}
          <button type="button" className="link-btn" onClick={onDischarge}>
            discharge the patient
          </button>{" "}
          instead: the monitor is freed and the tile disappears.
        </p>
      )}
      <div className="field">
        <label htmlFor="mon">Free monitor</label>
        <select id="mon" className="input" value={id} onChange={(e) => setId(e.target.value)}>
          {free?.length === 0 && <option value="">No free monitor</option>}
          {free?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.serialNumber} · {m.type}
            </option>
          ))}
        </select>
      </div>
    </Modal>
  );
}
