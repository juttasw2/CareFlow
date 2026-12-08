import { useState } from "react";
import { formatDate, formatDateTime, formatPlainDate, formatTime, isoWeekOf, shiftFromKey, shiftWeek, SHIFT_LABEL } from "../../../shared/time";
import type { ReportDto } from "../../../shared/types";
import { serverNow, useResource } from "../lib/live";
import { Link } from "../lib/router";
import { Icon } from "../ui/Icon";
import { AlarmPill, Empty, ErrorState, Loading, PriorityPill, Req } from "../ui/kit";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** C3-F4 Weekly ward report for the head nurse, with CSV export and the list of overdue handovers (C3-F3). */
export function ReportPage() {
  const current = isoWeekOf(serverNow());
  const [week, setWeek] = useState(current);
  const res = useResource<ReportDto>(`/report?week=${week}`, ["alarms", "handover", "report"]);
  const r = res.data;
  const maxDay = Math.max(1, ...(r?.perDay.map((d) => d.medium + d.high) ?? [1]));
  const [, wk] = week.split("-W");

  return (
    <main className="page narrow">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Ward report</h1>
            <Req ids="C3-F4" />
          </div>
          <p className="lead">
            Week {Number(wk)}
            {r && `, ${formatDate(r.from)} to ${formatDate(new Date(new Date(r.to).getTime() - 1))}`}. Alarms, response times and handover confirmations of ward 3B.
          </p>
        </div>
        <div className="actions no-print">
          <div className="segmented">
            <button onClick={() => setWeek(shiftWeek(week, -1))} aria-label="Previous week">
              <Icon name="chevronLeft" size={16} />
            </button>
            <button className={week === current ? "on" : ""} onClick={() => setWeek(current)}>
              This week
            </button>
            <button onClick={() => setWeek(shiftWeek(week, 1))} disabled={week >= current} aria-label="Next week">
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
          <a className="btn" href={`/api/report.csv?week=${week}`} download>
            <Icon name="download" size={18} /> CSV
          </a>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="printer" size={18} /> Print
          </button>
        </div>
      </div>

      {res.loading && !r ? (
        <Loading rows={3} />
      ) : !r ? (
        <ErrorState message={res.error ?? ""} onRetry={() => void res.view()} />
      ) : (
        <>
          <div className="kpis">
            <div className="card kpi">
              <div className="label">Alarms</div>
              <div className="value num">{r.alarms.total}</div>
              <div className="foot">
                {r.alarms.medium} medium, {r.alarms.high} high
              </div>
            </div>
            <div className="card kpi">
              <div className="label">Time to acknowledge</div>
              <div className="value num">
                {r.acknowledgement.medianMinutes ?? "–"}
                <small>min median</small>
              </div>
              <div className="foot">
                Longest {r.acknowledgement.maxMinutes ?? "–"} min · {r.acknowledgement.within10} of {r.acknowledgement.count} within 10 min
              </div>
            </div>
            <div className="card kpi">
              <div className="label">Escalations to a doctor</div>
              <div className="value num">{r.escalations}</div>
              <div className="foot">Not acknowledged in 10 min, or high priority</div>
            </div>
            <div className="card kpi">
              <div className="label">Handovers confirmed in time</div>
              <div className="value num">
                {r.handover.share === null ? "–" : `${Math.round(r.handover.share * 100)}%`}
              </div>
              <div className="foot">
                {r.handover.confirmedInTime} of {r.handover.items} patients within 30 min
              </div>
            </div>
          </div>

          <div className="grid-2 even" style={{ marginBottom: 16 }}>
            <section className="card">
              <div className="card-head">
                <h2>Alarms per day</h2>
                <div className="legend">
                  <span>
                    <i className="medium" />
                    Medium
                  </span>
                  <span>
                    <i className="high" />
                    High
                  </span>
                </div>
              </div>
              <div className="card-body">
                <div className="bars" role="img" aria-label="Alarms per day">
                  {r.perDay.map((d, i) => (
                    <div className="day" key={d.date} title={`${formatPlainDate(d.date)}: ${d.medium} medium, ${d.high} high, ${d.escalations} escalated`}>
                      <span className="small num strong">{d.medium + d.high || ""}</span>
                      <div className="stack-bar">
                        {d.high > 0 && <div className="seg high" style={{ height: `${(d.high / maxDay) * 100}%` }} />}
                        {d.medium > 0 && <div className="seg medium" style={{ height: `${(d.medium / maxDay) * 100}%` }} />}
                      </div>
                      <span className="lbl">{DAY[i]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section className="card">
              <div className="card-head">
                <h2>
                  Overdue handovers <Req ids="C3-F3" />
                </h2>
                <span className="small muted">{r.overdue.length}</span>
              </div>
              {r.overdue.length === 0 ? (
                <Empty icon="checkCircle" title="No overdue confirmations">
                  <p className="small">Patients not confirmed 30 minutes after the shift started appear here.</p>
                </Empty>
              ) : (
                <ul className="feed">
                  {r.overdue.map((o) => {
                    const s = shiftFromKey(o.shiftKey);
                    return (
                      <li key={o.itemId}>
                        <span className="ic red">
                          <Icon name="clock" size={15} />
                        </span>
                        <div className="body">
                          <b>
                            Bed {o.bed}, {o.patientName}
                          </b>
                          <p>
                            {SHIFT_LABEL[s.name]} {formatDate(s.start)}, outgoing {o.outgoingNurse ?? "unknown"}. Due {formatTime(o.dueAt)}.
                          </p>
                        </div>
                        <Link to="/handover" className="btn xs">
                          Open
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <section className="card table-wrap">
            <div className="card-head">
              <h2>All alarms of the week</h2>
              <span className="small muted">{r.alarmList.length}</span>
            </div>
            {r.alarmList.length === 0 ? (
              <Empty icon="bell" title="No alarms this week" />
            ) : (
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Raised</th>
                    <th>Bed</th>
                    <th>Patient</th>
                    <th>Trigger</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th className="r">To acknowledge</th>
                    <th>Escalated</th>
                  </tr>
                </thead>
                <tbody>
                  {r.alarmList.map((a) => {
                    const ack = a.acknowledgedAt ? Math.round((new Date(a.acknowledgedAt).getTime() - new Date(a.raisedAt).getTime()) / 60_000) : null;
                    return (
                      <tr key={a.id}>
                        <td className="num nowrap">{formatDateTime(a.raisedAt)}</td>
                        <td className="num">{a.bed}</td>
                        <td>{a.patientName}</td>
                        <td>{a.triggerTotal >= 5 ? `NEWS2 ${a.triggerTotal}` : `Red score (${a.triggerTotal})`}</td>
                        <td>
                          <PriorityPill priority={a.priority} />
                        </td>
                        <td>
                          <AlarmPill alarm={a} />
                        </td>
                        <td className="r num">{ack === null ? "–" : `${ack} min`}</td>
                        <td>{a.escalatedAt ? `${formatTime(a.escalatedAt)}, ${a.escalatedTo ?? "no doctor"}` : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </main>
  );
}
