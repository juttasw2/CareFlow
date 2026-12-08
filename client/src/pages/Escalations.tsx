import { formatTime } from "../../../shared/time";
import type { AlarmDto } from "../../../shared/types";
import { useSession, useWard } from "../lib/context";
import { alarmStory, since } from "../lib/format";
import { useNow, useResource } from "../lib/live";
import { Link } from "../lib/router";
import { useAlarmActions } from "../ui/alarm";
import { CheckInBanner } from "../ui/CheckIn";
import { Icon } from "../ui/Icon";
import { AlarmPill, Empty, Loading, PriorityPill, Req, ScoreBox } from "../ui/kit";
import { TILE_VITALS, VitalValue } from "../ui/Tile";

/**
 * C2-F4 The doctor's view, laid out for a phone: the alarms escalated to him, with the current score,
 * the key vital signs and one tap to the patient or to close the alarm with a note.
 */
export function EscalationsPage() {
  const { user } = useSession();
  const { ward } = useWard();
  const mine = useResource<AlarmDto[]>("/alarms?scope=mine", ["alarms", "ward"]);
  const actions = useAlarmActions(() => void mine.refresh());
  const now = useNow(10_000);
  const tiles = ward?.data?.tiles ?? [];
  // Nobody at the bed yet comes first, then the most recent escalation.
  const open = (mine.data ?? []).filter((a) => !a.closedAt).sort((a, b) =>
    Number(!!a.acknowledgedAt) - Number(!!b.acknowledgedAt) || (b.escalatedAt ?? b.raisedAt).localeCompare(a.escalatedAt ?? a.raisedAt));
  const closed = (mine.data ?? []).filter((a) => a.closedAt);
  const others = (ward?.data?.openAlarms ?? []).filter((a) => !open.some((m) => m.id === a.id));

  return (
    <main className="page phone">
      <div className="page-head" style={{ marginBottom: 12 }}>
        <div>
          <div className="title-row">
            <h1>Escalations</h1>
            <Req ids="C2-F4" />
          </div>
          <p className="lead">
            {user.displayName}, ward 3B. {open.length === 0 ? "Nothing waiting for you." : `${open.length} waiting for you.`}
          </p>
        </div>
      </div>

      <CheckInBanner purpose="escalations" />

      {mine.loading && !mine.data ? (
        <Loading rows={2} />
      ) : open.length === 0 ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <Empty icon="checkCircle" title="No escalated alarms">
            <p className="small">Alarms not acknowledged within 10 minutes, and every alarm at NEWS2 7 or more, appear here.</p>
          </Empty>
        </div>
      ) : (
        open.map((a) => {
          const tile = tiles.find((t) => t.admissionId === a.admissionId);
          return (
            <article key={a.id} className="esc-card">
              <div className="top">
                <ScoreBox score={tile?.score} size="lg" />
                <div className="who">
                  <span className="small muted">
                    Bed {a.bed} · escalated {formatTime(a.escalatedAt)}, {since(a.escalatedAt, now)} ago
                  </span>
                  <b>{a.patientName}</b>
                  <div className="row" style={{ marginTop: 4 }}>
                    <PriorityPill priority={a.priority} />
                    <AlarmPill alarm={a} />
                  </div>
                </div>
              </div>
              <p className="why">{alarmStory(a, user.displayName)}</p>
              {tile && (
                <div className="vitals">
                  {TILE_VITALS.map((v) => (
                    <div key={v.p}>
                      <span className="small muted" style={{ display: "block" }}>
                        {v.label}
                      </span>
                      <VitalValue tile={tile} p={v.p} />
                    </div>
                  ))}
                </div>
              )}
              <div className="btns">
                <Link to={`/patients/${a.admissionId}`} className="btn lg">
                  <Icon name="user" size={18} /> Open patient
                </Link>
                <button className="btn lg primary" onClick={() => actions.close(a)}>
                  <Icon name="check" size={18} /> Close with note
                </button>
              </div>
            </article>
          );
        })
      )}

      {others.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2 style={{ marginBottom: 8 }}>Other open alarms on the ward</h2>
          <div className="card">
            <ul className="feed">
              {others.map((a) => (
                <li key={a.id}>
                  <span className="ic orange">
                    <Icon name="bell" size={15} />
                  </span>
                  <div className="body">
                    <b>
                      Bed {a.bed}, {a.patientName}
                    </b>
                    <p>
                      {a.triggerSummary} · <AlarmPill alarm={a} />
                    </p>
                  </div>
                  <Link to={`/patients/${a.admissionId}`} className="btn xs">
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {closed.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2 style={{ marginBottom: 8 }}>Closed in the last 12 hours</h2>
          <div className="card">
            <ul className="feed">
              {closed.map((a) => (
                <li key={a.id}>
                  <span className="ic green">
                    <Icon name="checkCircle" size={15} />
                  </span>
                  <div className="body">
                    <b>
                      Bed {a.bed}, {a.patientName}
                    </b>
                    <p>{a.closingNote}</p>
                  </div>
                  <time className="num">{formatTime(a.closedAt)}</time>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {actions.dialog}
    </main>
  );
}
