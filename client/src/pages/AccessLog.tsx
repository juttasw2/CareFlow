import { useState } from "react";
import { formatDateTime } from "../../../shared/time";
import { ROLE_LABEL, type AccessLogEntryDto, type AccessLogPatientDto, type AccessLogVerifyDto } from "../../../shared/types";
import { api, errorText } from "../lib/api";
import { EMBED } from "../lib/embed";
import { useResource } from "../lib/live";
import { groupNumber } from "../lib/format";
import { Icon } from "../ui/Icon";
import { Empty, ErrorState, Loading, Req, useToast } from "../ui/kit";

const ACTION_LABEL: Record<AccessLogEntryDto["action"], string> = { view: "Viewed", create: "Created", change: "Changed", export: "Exported" };
const ACTION_TONE: Record<AccessLogEntryDto["action"], string> = { view: "gray", create: "blue", change: "orange", export: "red" };

/** Converts a datetime-local value (ward time in the browser) to ISO for the API. */
const toIso = (local: string) => (local ? new Date(local).toISOString() : "");

/** C4-F4 Who opened which patient data, filtered by patient and period, with CSV for the data protection officer (scenario S4). */
export function AccessLogPage() {
  const patients = useResource<AccessLogPatientDto[]>("/access-log/patients", []);
  const toast = useToast();
  const [patientId, setPatientId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [verify, setVerify] = useState<AccessLogVerifyDto | null>(null);
  const query = new URLSearchParams();
  if (patientId) query.set("patientId", patientId);
  if (from) query.set("from", toIso(from));
  if (to) query.set("to", toIso(to));
  const qs = query.toString();
  const log = useResource<AccessLogEntryDto[]>(`/access-log${qs ? `?${qs}` : ""}`, []);
  const patient = patients.data?.find((p) => p.id === patientId);

  // One request per click, so the export is logged once (a download link could be fetched twice).
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetch(`/api/access-log.csv${qs ? `?${qs}` : ""}`, {
        credentials: "same-origin",
        headers: EMBED ? { "x-careflow-as": EMBED.as } : {},
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Export failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "careflow-access-log.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      void log.refresh();
    } catch (err) {
      toast({ title: "Export failed", text: errorText(err), kind: "error" });
    } finally {
      setExporting(false);
    }
  };

  const check = async () => {
    try {
      const v = await api<AccessLogVerifyDto>("/access-log/verify");
      setVerify(v);
    } catch (err) {
      toast({ title: "Check failed", text: errorText(err), kind: "error" });
    }
  };

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Access log</h1>
            <Req ids={["C4-F4", "C5-NF2"]} />
          </div>
          <p className="lead">Every view, change and export of patient data. Entries cannot be changed or deleted.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={check}>
            <Icon name="shield" size={18} /> Check integrity
          </button>
          <button className="btn primary" onClick={exportCsv} disabled={exporting}>
            <Icon name="download" size={18} /> Export CSV
          </button>
        </div>
      </div>

      {verify && (
        <div className={`banner ${verify.valid ? "green" : "red"}`}>
          <span className="icon">
            <Icon name={verify.valid ? "shield" : "alert"} size={18} />
          </span>
          <div className="body">
            <b>{verify.valid ? `Hash chain intact: ${verify.entries} entries` : `Hash chain broken at entry ${verify.brokenAt}`}</b>
            <p>
              Each entry contains the hash of the one before. The database also refuses updates and deletes of the log.
            </p>
          </div>
        </div>
      )}

      <section className="card pad" style={{ marginBottom: 16 }}>
        <div className="form-grid log-filters">
          <div className="field">
            <label htmlFor="al-patient">Patient</label>
            <select id="al-patient" className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
              <option value="">All patients</option>
              {patients.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} · {groupNumber(p.patientNumber)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="al-from">From</label>
            <input id="al-from" className="input" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="al-to">To</label>
            <input id="al-to" className="input" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button className="btn" disabled={!patientId && !from && !to} onClick={() => (setPatientId(""), setFrom(""), setTo(""))}>
            Reset
          </button>
        </div>
      </section>

      {log.loading && !log.data ? (
        <Loading />
      ) : !log.data ? (
        <ErrorState message={log.error ?? ""} onRetry={() => void log.view()} />
      ) : log.data.length === 0 ? (
        <div className="card">
          <Empty icon="shield" title="No entries for this filter" />
        </div>
      ) : (
        <section className="card table-wrap">
          <div className="card-head">
            <h2>{patient ? `Access to ${patient.displayName}` : "All entries"}</h2>
            <span className="small muted">
              {log.data.length === 500 ? "Latest 500 shown; the CSV contains all" : `${log.data.length} entries`}
            </span>
          </div>
          <table className="table compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>User</th>
                <th>Role</th>
                <th>Patient</th>
                <th>Action</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {log.data.map((e) => (
                <tr key={e.seq}>
                  <td className="num muted">{e.seq}</td>
                  <td className="num nowrap">{formatDateTime(e.at)}</td>
                  <td>
                    <b>{e.userName}</b>
                    <span className="sub">{e.username}</span>
                  </td>
                  <td>{ROLE_LABEL[e.role]}</td>
                  <td>
                    {e.patientName ?? <span className="muted">–</span>}
                    {e.patientNumber && <span className="sub num">{groupNumber(e.patientNumber)}</span>}
                  </td>
                  <td>
                    <span className={`pill plain ${ACTION_TONE[e.action]}`}>{ACTION_LABEL[e.action]}</span>
                  </td>
                  <td>{e.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
