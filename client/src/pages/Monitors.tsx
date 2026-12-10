import { useState } from "react";
import { formatDate, formatDateTime, formatTime } from "../../../shared/time";
import type { MonitorDto, RegisteredMonitorDto, RejectedReadingDto } from "../../../shared/types";
import { errorText, patch, post } from "../lib/api";
import { useNow, useResource } from "../lib/live";
import { Icon } from "../ui/Icon";
import { Empty, ErrorState, Loading, Modal, Req, useToast } from "../ui/kit";

/** C1-F1: the monitor types of the ward to choose from (Jutta's test); another type can still be typed in. */
const MONITOR_TYPES = ["Bedside monitor BM-5", "Bedside monitor BM-7", "Transport monitor TM-3", "Telemetry transmitter TX-2"];

/** C1-F1 Register monitor (API key shown once), deactivate; C1-F3 rejected readings. */
export function MonitorsPage() {
  const res = useResource<MonitorDto[]>("/monitors", ["monitors", "ward"]);
  const rejected = useResource<RejectedReadingDto[]>("/monitors/rejected", ["monitors"]);
  const toast = useToast();
  const now = useNow(5000);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (m: MonitorDto) => {
    setBusy(m.id);
    try {
      await patch(`/monitors/${m.id}`, { active: !m.active });
      toast({ title: `${m.serialNumber} ${m.active ? "deactivated" : "activated"}`, text: m.active ? "Its readings are rejected from now on." : undefined, kind: "success" });
      void res.refresh();
    } catch (err) {
      toast({ title: "Not changed", text: errorText(err), kind: "error" });
    } finally {
      setBusy(null);
    }
  };

  const list = res.data ?? [];
  const sending = list.filter((m) => m.lastReadingAt && now.getTime() - new Date(m.lastReadingAt).getTime() < 30_000).length;

  return (
    <main className="page narrow">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Monitors</h1>
            <Req ids={["C1-F1", "C1-F3"]} />
          </div>
          <p className="lead">
            {list.length} registered, {list.filter((m) => m.assignedBed).length} at a bed, {sending} sending right now.
          </p>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} /> Register monitor
        </button>
      </div>

      {res.loading && !res.data ? (
        <Loading />
      ) : !res.data ? (
        <ErrorState message={res.error ?? ""} />
      ) : (
        <div className="card table-wrap" style={{ marginBottom: 16 }}>
          <table className="table compact">
            <thead>
              <tr>
                <th>Serial number</th>
                <th>Type</th>
                <th>Status</th>
                <th>Bed</th>
                <th>Last reading</th>
                <th>Registered</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const live = m.lastReadingAt && now.getTime() - new Date(m.lastReadingAt).getTime() < 30_000;
                return (
                  <tr key={m.id}>
                    <td className="strong num">
                      <span className="row" style={{ gap: 6 }}>
                        <Icon name="activity" size={14} className={live ? "" : "muted"} />
                        {m.serialNumber}
                      </span>
                    </td>
                    <td>{m.type}</td>
                    <td>{m.active ? <span className="pill green">Active</span> : <span className="pill gray">Deactivated</span>}</td>
                    <td className="num nowrap">{m.assignedBed ? `Bed ${m.assignedBed}` : <span className="muted">Free</span>}</td>
                    <td className="num">{m.lastReadingAt ? formatTime(m.lastReadingAt, true) : <span className="muted">–</span>}</td>
                    <td className="num">{formatDate(m.registeredAt)}</td>
                    <td className="r">
                      <button
                        className="btn xs"
                        disabled={busy === m.id || (m.active && !!m.assignedBed)}
                        title={m.active && m.assignedBed ? "Remove it from the bed first" : undefined}
                        onClick={() => void toggle(m)}
                      >
                        {m.active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <h2>
            Rejected readings <Req ids="C1-F3" />
          </h2>
          <span className="small muted">Last 50</span>
        </div>
        {!rejected.data || rejected.data.length === 0 ? (
          <Empty icon="shield" title="No rejected readings">
            <p className="small">Readings with an invalid API key, from a deactivated or unassigned monitor, or with improbable values are listed here.</p>
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Monitor</th>
                  <th>Reason</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {rejected.data.map((r) => (
                  <tr key={r.id}>
                    <td className="num nowrap">{formatDateTime(r.receivedAt)}</td>
                    <td className="num">{r.serialNumber ?? <span className="muted">unknown</span>}</td>
                    <td>
                      <span className="pill orange plain">{r.reason}</span>
                    </td>
                    <td className="small">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {adding && <RegisterModal onClose={() => setAdding(false)} onSaved={() => void res.refresh()} />}
    </main>
  );
}

function RegisterModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [serial, setSerial] = useState("");
  const [type, setType] = useState("Bedside monitor BM-5");
  const [created, setCreated] = useState<RegisteredMonitorDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    try {
      const m = await post<RegisteredMonitorDto>("/monitors", { serialNumber: serial.trim(), type: type.trim() });
      setCreated(m);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (created) {
    return (
      <Modal
        icon="key"
        title={`${created.serialNumber} registered`}
        description="Configure this API key on the monitor now. It is shown only once; CareFlow stores a hash of it."
        onClose={onClose}
        footer={
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        }
      >
        <div className="code num">{created.apiKey}</div>
        <button
          className="btn sm"
          onClick={() => {
            void navigator.clipboard?.writeText(created.apiKey).then(() => setCopied(true));
          }}
        >
          <Icon name={copied ? "check" : "copy"} size={16} /> {copied ? "Copied" : "Copy key"}
        </button>
        <p className="small muted">
          The monitor sends readings to <span className="num">POST /api/monitor/readings</span> with the header <span className="num">x-api-key</span>.
        </p>
      </Modal>
    );
  }
  return (
    <Modal
      icon="monitor"
      title={
        <span className="row">
          Register monitor <Req ids="C1-F1" />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!serial.trim() || !type.trim()}>
            Register and create key
          </button>
        </>
      }
    >
      {error && <div className="form-error">{error}</div>}
      <div className="field">
        <label htmlFor="m-serial">Serial number</label>
        <input id="m-serial" className="input num" value={serial} onChange={(e) => (setSerial(e.target.value.toUpperCase()), setError(null))} placeholder="MON-25" />
      </div>
      <div className="field">
        <label htmlFor="m-type">Type</label>
        <input id="m-type" className="input" list="m-type-list" value={type} onChange={(e) => setType(e.target.value)} placeholder="Choose a type or enter another" />
        <datalist id="m-type-list">
          {MONITOR_TYPES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <span className="help">The types already on the ward are listed; another type can be typed in.</span>
      </div>
    </Modal>
  );
}
