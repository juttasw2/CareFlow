import { useEffect, useState } from "react";
import { formatDateTime } from "../../../shared/time";
import { useWard } from "../lib/context";
import { alarmStateLabel, alarmTone, band, BAND_LABEL, oxygenText } from "../lib/format";
import { navigate } from "../lib/router";
import { Icon } from "../ui/Icon";
import { Empty, Loading, Req, ScoreBox } from "../ui/kit";

/** All patients on the ward as a searchable list (C2-F1, list form). */
export function PatientsPage() {
  const { ward } = useWard();
  const [q, setQ] = useState("");
  useEffect(() => {
    void ward?.view();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const tiles = [...(ward?.data?.tiles ?? [])].sort((a, b) => a.bed - b.bed);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = tiles.filter((t) => words.every((w) => `${t.bed} ${t.patient.familyName} ${t.patient.givenName}`.toLowerCase().includes(w)));

  return (
    <main className="page narrow">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Patients</h1>
            <Req ids={["C2-F1", "C5-NF3"]} />
          </div>
          <p className="lead">Everyone admitted to ward 3B, by bed. CareFlow keeps identity, bed and monitoring data only.</p>
        </div>
        <div className="search-trigger" style={{ cursor: "auto" }}>
          <Icon name="search" size={18} />
          <input style={{ border: 0, outline: "none", flex: 1, background: "transparent" }} placeholder="Filter by name or bed" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter patients" />
        </div>
      </div>
      {!ward?.data ? (
        <Loading />
      ) : shown.length === 0 ? (
        <div className="card">
          <Empty icon="users" title={tiles.length ? "No patient matches the filter" : "No patients on the ward"} />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Bed</th>
                <th>Patient</th>
                <th>NEWS2</th>
                <th>Admitted</th>
                <th>Monitor</th>
                <th>Alarm</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.admissionId} className="click" onClick={() => navigate(`/patients/${t.admissionId}`)}>
                  <td className="strong num" style={{ fontSize: 16 }}>
                    {t.bed}
                  </td>
                  <td>
                    <b>{t.patient.displayName}</b>
                    <span className="sub">
                      {t.patient.age} y, {oxygenText(t)}
                      {t.patient.pregnant ? ", pregnant" : ""}
                    </span>
                  </td>
                  <td>
                    <div className="row">
                      <ScoreBox score={t.score} size="sm" /> {BAND_LABEL[band(t.score)]}
                    </div>
                  </td>
                  <td className="num">{formatDateTime(t.admittedAt)}</td>
                  <td>
                    {t.monitor ? (
                      <span className="row" style={{ gap: 6 }}>
                        <Icon name="activity" size={14} className={t.monitor.live ? "" : "muted"} />
                        {t.monitor.serialNumber}
                      </span>
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </td>
                  <td>{t.alarm ? <span className={`pill ${alarmTone(t.alarm)}`}>{alarmStateLabel(t.alarm)}</span> : <span className="muted">–</span>}</td>
                  <td className="r">
                    <Icon name="chevronRight" size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
