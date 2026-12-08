import { formatTime } from "../../../shared/time";
import type { AlarmDto } from "../../../shared/types";
import { isClinical, isNurse, useSession } from "../lib/context";
import { since } from "../lib/format";
import { useNow, useResource } from "../lib/live";
import { Link, navigate, useLocation } from "../lib/router";
import { useAlarmActions } from "../ui/alarm";
import { Empty, ErrorState, Loading, PriorityPill, Req, AlarmPill } from "../ui/kit";

type Scope = "open" | "shift" | "mine";

/** C2-F2 to C2-F5: open alarms and the alarms of this shift, with acknowledge and close. */
export function AlarmsPage() {
  const { user } = useSession();
  const { search } = useLocation();
  const scope = (["open", "shift", "mine"].includes(search.get("scope") ?? "") ? search.get("scope") : "open") as Scope;
  const res = useResource<AlarmDto[]>(`/alarms?scope=${scope}`, ["alarms", "ward"]);
  const actions = useAlarmActions(() => void res.refresh());
  const now = useNow(15_000);
  const tabs: [Scope, string][] = [
    ["open", "Open"],
    ["shift", "This shift"],
  ];
  if (user.role === "doctor") tabs.push(["mine", "Escalated to me"]);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>Alarms</h1>
            <Req ids={["C2-F2", "C2-F3", "C2-F4", "C2-F5"]} label="C2-F2 to F5" />
          </div>
          <p className="lead">
            An alarm starts at NEWS2 5 or with a red score. Not acknowledged within 10 minutes, it goes to the doctor on duty; at 7 or more at once.
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={scope === k} className={scope === k ? "on" : ""} onClick={() => navigate(`/alarms?scope=${k}`, { replace: true })}>
            {label}
            {scope === k && res.data && <span className="n">{res.data.length}</span>}
          </button>
        ))}
      </div>
      {res.loading && !res.data ? (
        <Loading />
      ) : !res.data ? (
        <ErrorState message={res.error ?? ""} onRetry={() => void res.view()} />
      ) : res.data.length === 0 ? (
        <div className="card">
          <Empty icon="checkCircle" title={scope === "open" ? "No open alarms" : "No alarms in this shift"} />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Raised</th>
                <th>Bed</th>
                <th>Patient</th>
                <th>Trigger</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Response</th>
                <th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {res.data.map((a) => (
                <tr key={a.id}>
                  <td className="num nowrap">
                    {formatTime(a.raisedAt)}
                    <span className="sub">{a.closedAt ? "" : `${since(a.raisedAt, now)} ago`}</span>
                  </td>
                  <td className="strong num">{a.bed}</td>
                  <td>
                    <Link to={`/patients/${a.admissionId}`} className="strong" style={{ color: "var(--text)" }}>
                      {a.patientName}
                    </Link>
                  </td>
                  <td>
                    {a.triggerTotal >= 5 ? `NEWS2 ${a.triggerTotal}` : `Red score, NEWS2 ${a.triggerTotal}`}
                    <span className="sub">{a.triggerSummary}</span>
                  </td>
                  <td>
                    <PriorityPill priority={a.priority} />
                  </td>
                  <td>
                    <AlarmPill alarm={a} />
                  </td>
                  <td className="small">
                    {a.acknowledgedAt && <div>Acknowledged {formatTime(a.acknowledgedAt)} by {a.acknowledgedBy}</div>}
                    {a.escalatedAt && <div>Doctor {a.escalatedTo ?? "not checked in"}, {formatTime(a.escalatedAt)}</div>}
                    {!a.acknowledgedAt && !a.escalatedAt && a.escalationDueAt && <div>To doctor at {formatTime(a.escalationDueAt)}</div>}
                    {a.closedAt && (
                      <div title={a.closingNote ?? ""}>
                        Closed {formatTime(a.closedAt)}: {a.closingNote}
                      </div>
                    )}
                  </td>
                  <td className="r">
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      {!a.closedAt && !a.acknowledgedAt && isNurse(user.role) && (
                        <button className="btn xs primary" disabled={actions.busy === a.id} onClick={() => void actions.acknowledge(a)}>
                          Acknowledge
                        </button>
                      )}
                      {!a.closedAt && a.state !== "raised" && isClinical(user.role) && (a.acknowledgedAt || !isNurse(user.role)) && (
                        <button className="btn xs" onClick={() => actions.close(a)}>
                          Close
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {actions.dialog}
    </main>
  );
}
