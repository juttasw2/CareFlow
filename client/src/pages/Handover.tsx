import { useState } from "react";
import { formatTime, SHIFT_LABEL, shiftLabel } from "../../../shared/time";
import type { HandoverDto, HandoverItemDto } from "../../../shared/types";
import { errorText, post, put } from "../lib/api";
import { useNow, useResource } from "../lib/live";
import { Link } from "../lib/router";
import { CheckInBanner } from "../ui/CheckIn";
import { Icon, type IconName } from "../ui/Icon";
import { BandChip, Empty, ErrorState, Loading, Req, useToast } from "../ui/kit";

const MAX_REMARK = 500;

/** C3-F1 Handover summary, C3-F2 remarks by the outgoing nurse, C3-F3 confirmation by the incoming nurse. */
export function HandoverPage() {
  const res = useResource<HandoverDto>("/handover", ["handover", "shift"]);
  const now = useNow(15_000);
  const [bed, setBed] = useState<number | "all">("all");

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
        <ErrorState message={res.error ?? ""} onRetry={() => void res.view()} />
      </main>
    );
  }
  const h = res.data;
  const items = bed === "all" ? h.items : h.items.filter((i) => i.bed === bed);
  const share = h.total ? Math.round((h.confirmed / h.total) * 100) : 0;
  const confirmLate = now.getTime() > new Date(h.confirmBy).getTime();

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Handover</h1>
            <Req ids={["C3-F1", "C3-F2", "C3-F3"]} />
          </div>
          <p className="lead">
            {SHIFT_LABEL[h.fromShift.name]} to {SHIFT_LABEL[h.toShift.name].toLowerCase()}, {formatTime(h.toShift.start)}. Patients with the highest
            score first.
          </p>
        </div>
        <div className="actions no-print">
          <select className="input" style={{ width: 160 }} value={bed} onChange={(e) => setBed(e.target.value === "all" ? "all" : Number(e.target.value))} aria-label="Bed">
            <option value="all">All beds</option>
            {[...h.items].sort((a, b) => a.bed - b.bed).map((i) => (
              <option key={i.id} value={i.bed}>
                Bed {i.bed}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="printer" size={18} /> Print
          </button>
        </div>
      </div>

      <CheckInBanner purpose="handover" />

      <div className="kpis">
        <Kpi label="From" value={SHIFT_LABEL[h.fromShift.name]} foot={`${shiftLabel(h.fromShift).split(", ")[1]}. Outgoing: ${h.outgoingNurse ?? "nobody checked in"}`} />
        <Kpi label="Available since" value={formatTime(h.availableAt)} foot="30 minutes before the end of the shift" />
        <Kpi label="Confirm by" value={formatTime(h.confirmBy)} foot={confirmLate && h.status === "open" ? "Overdue items go to the head nurse" : "30 minutes after the shift starts"} tone={confirmLate && h.status === "open" ? "red" : undefined} />
        <div className="card kpi">
          <div className="label">
            Confirmed <Req ids="C3-F3" />
          </div>
          <div className="value num">
            {h.confirmed}
            <small>of {h.total}</small>
          </div>
          <div className={`progress${share === 100 ? " green" : ""}`} style={{ marginTop: 10 }}>
            <div style={{ width: `${share}%` }} />
          </div>
        </div>
      </div>

      {h.status === "completed" && (
        <div className="banner green">
          <span className="icon">
            <Icon name="checkCircle" size={18} />
          </span>
          <div className="body">
            <b>Handover completed</b>
            <p>Every patient was confirmed. The summary of the current shift is generated at {formatTime(h.nextAvailableAt)}.</p>
          </div>
        </div>
      )}
      {h.hint && h.status === "open" && (
        <div className="banner">
          <span className="icon">
            <Icon name="info" size={18} />
          </span>
          <div className="body">
            <p>{h.hint}</p>
          </div>
        </div>
      )}

      <section className="card">
        {items.length === 0 ? (
          <Empty icon="clipboard" title="No patients in this handover" />
        ) : (
          items.map((i) => <Item key={i.id} item={i} h={h} onChange={() => void res.refresh()} />)
        )}
      </section>
    </main>
  );
}

function Kpi({ label, value, foot, tone }: { label: string; value: string; foot?: string; tone?: "red" }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value num" style={{ fontSize: 22, color: tone === "red" ? "var(--high-text)" : undefined }}>
        {value}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

const TREND: Record<HandoverItemDto["trend"], { icon: IconName; text: string }> = {
  rising: { icon: "trendUp", text: "Rising" },
  declining: { icon: "trendDown", text: "Falling" },
  stable: { icon: "minus", text: "Stable" },
  unknown: { icon: "minus", text: "No trend" },
};

function Item({ item: i, h, onChange }: { item: HandoverItemDto; h: HandoverDto; onChange: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = draft ?? i.remark;
  const dirty = draft !== null && draft !== i.remark;
  const tr = TREND[i.trend];

  const save = async () => {
    setBusy(true);
    try {
      await put(`/handover/items/${i.id}/remark`, { remark: text });
      setDraft(null);
      toast({ title: `Remark saved, bed ${i.bed}`, kind: "success" });
      onChange();
    } catch (err) {
      toast({ title: "Remark not saved", text: errorText(err), kind: "error" });
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    setBusy(true);
    try {
      await post(`/handover/items/${i.id}/confirm`);
      toast({ title: `Bed ${i.bed} taken over`, text: `${i.patient.displayName} is now in your care.`, kind: "success" });
      onChange();
    } catch (err) {
      toast({ title: "Not confirmed", text: errorText(err), kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const events = [
    ...i.alarms.map((a) => ({
      at: a.raisedAt,
      text: `${formatTime(a.raisedAt)} alarm, ${a.triggerTotal >= 5 ? `NEWS2 ${a.triggerTotal}` : "red score"} (${a.triggerSummary})${a.escalatedAt ? `, escalated to ${a.escalatedTo ?? "doctor"}` : ""}${a.closedAt ? `. Closed ${formatTime(a.closedAt)}: ${a.closingNote}` : ", still open"}`,
    })),
    ...i.observationChanges.map((o) => ({
      at: o.recordedAt,
      text: `${formatTime(o.recordedAt)} ${o.supplementalOxygen ? "on oxygen" : "on room air"}, ${o.consciousness === "alert" ? "alert" : o.consciousness} (${o.recordedBy})`,
    })),
    ...i.notes.map((n) => ({ at: n.createdAt, text: `${formatTime(n.createdAt)} ${n.author}: ${n.text}` })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className={`ho-item${i.confirmedAt ? " confirmed" : i.overdue ? " overdue" : ""}`}>
      <div>
        <div className="small muted">Bed {i.bed}</div>
        <Link to={`/patients/${i.admissionId}`} className="strong" style={{ color: "var(--text)", fontSize: 15 }}>
          {i.patient.displayName}
        </Link>
        <div className="small muted">{i.patient.age} y</div>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <BandChip score={i.currentScore} />
        </div>
        <div className="small" style={{ marginTop: 8 }}>
          <span className={`trend ${i.trend}`}>
            <Icon name={tr.icon} size={14} /> {tr.text}
          </span>
          <span className="muted">
            {" "}
            · start {i.startScore ?? "–"}, highest {i.highestScore ?? "–"}
          </span>
        </div>
      </div>
      <div>
        <div className="ho-col-title">During the {SHIFT_LABEL[h.fromShift.name].toLowerCase()}</div>
        {events.length === 0 ? (
          <p className="small muted">No alarms, observation changes or notes.</p>
        ) : (
          <ul>
            {events.map((e, k) => (
              <li key={k}>{e.text}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <div className="field">
          <label className="ho-col-title" htmlFor={`remark-${i.id}`} style={{ margin: 0 }}>
            Remark of the outgoing nurse <Req ids="C3-F2" />
          </label>
          {h.canRemark && !i.confirmedAt ? (
            <>
              <textarea
                id={`remark-${i.id}`}
                className="input"
                rows={3}
                value={text}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="What should the next nurse know?"
                aria-invalid={text.length > MAX_REMARK}
              />
              <div className="row between">
                <span className={`counter${text.length > MAX_REMARK ? " over" : ""}`}>
                  {text.length}/{MAX_REMARK}
                </span>
                <button className="btn xs" disabled={!dirty || busy || text.length > MAX_REMARK} onClick={save}>
                  Save remark
                </button>
              </div>
            </>
          ) : (
            <p className="small">
              {i.remark ? (
                <>
                  “{i.remark}” <span className="muted">— {i.remarkBy}, {formatTime(i.remarkAt)}</span>
                </>
              ) : (
                <span className="muted">No remark.</span>
              )}
            </p>
          )}
        </div>
        {i.confirmedAt ? (
          <span className="pill green">
            Confirmed by {i.confirmedBy}, {formatTime(i.confirmedAt)}
          </span>
        ) : h.canConfirm ? (
          <button className="btn primary sm" disabled={busy || dirty} onClick={confirm}>
            <Icon name="check" size={16} /> Confirm takeover
          </button>
        ) : (
          <span className={`pill ${i.overdue ? "red" : "gray"}`}>{i.overdue ? "Overdue, on the head nurse's list" : "Waiting for the incoming nurse"}</span>
        )}
      </div>
    </div>
  );
}
