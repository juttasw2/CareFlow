import { Fragment, useEffect, useState } from "react";
import { CATEGORY_NAME, REQUIREMENTS, type RequirementCategory } from "../../../shared/requirements";
import { pageAllowed } from "../../../shared/access";
import { useSession } from "../lib/context";
import { Link } from "../lib/router";
import { Icon } from "../ui/Icon";

const SCENARIOS = [
  { id: "S1", title: "Admission", who: "Léa Fontaine, nurse", steps: "Ward overview › Admit patient › Use scenario S1 data. Paul's tile appears with NEWS2 within seconds." },
  { id: "S2", title: "Alarm and escalation", who: "Léa, then Dr. Jonas Weber", steps: "Paul reaches NEWS2 6 at 02:40. Do not acknowledge; move the clock 10 minutes. Sign in as Dr. Weber: Escalations shows Paul." },
  { id: "S3", title: "Handover", who: "Léa, then Nadia Rossier", steps: "Handover: Léa adds remarks. Nadia checks in for the early shift and confirms each patient." },
  { id: "S4", title: "Data protection request", who: "Thomas Brunner, administrator", steps: "Access log › patient ROCHAT, Paul › Export CSV. The export itself is logged too." },
];

/** Traceability from the A1 requirements to the screens and the automated tests (specs/traceability.md). */
export function RequirementsPage() {
  const { user, meta } = useSession();
  const [cat, setCat] = useState<RequirementCategory | "all">("all");
  const [open, setOpen] = useState<string | null>(location.hash.slice(1) || null);

  useEffect(() => {
    if (open) document.getElementById(`req-${open}`)?.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = REQUIREMENTS.filter((r) => cat === "all" || r.category === cat);
  const fr = REQUIREMENTS.filter((r) => r.kind === "functional").length;
  const partial = REQUIREMENTS.filter((r) => r.status === "partial").length;
  const tests = new Set(REQUIREMENTS.flatMap((r) => r.tests.map((t) => t.split(" › ")[0]))).size;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Requirements and traceability</h1>
          <p className="lead">CareFlow Release 1, specification v0.4. Each requirement links to where it is in the app and the tests that verify it.</p>
        </div>
      </div>

      <div className="kpis">
        <div className="card kpi">
          <div className="label">Requirements</div>
          <div className="value num">{REQUIREMENTS.length}</div>
          <div className="foot">
            {fr} functional, {REQUIREMENTS.length - fr} non-functional
          </div>
        </div>
        <div className="card kpi">
          <div className="label">Implemented</div>
          <div className="value num">{REQUIREMENTS.length - partial}</div>
          <div className="foot">{partial} partly, see the notes</div>
        </div>
        <div className="card kpi">
          <div className="label">Test files</div>
          <div className="value num">{tests}</div>
          <div className="foot">Unit, integration and end-to-end</div>
        </div>
        <div className="card kpi">
          <div className="label">Scenarios</div>
          <div className="value num">4</div>
          <div className="foot">S1 to S4, playable in demo mode</div>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button className={cat === "all" ? "on" : ""} onClick={() => setCat("all")}>
          All <span className="n">{REQUIREMENTS.length}</span>
        </button>
        {(Object.keys(CATEGORY_NAME) as RequirementCategory[]).map((c) => (
          <button key={c} className={cat === c ? "on" : ""} onClick={() => setCat(c)} title={CATEGORY_NAME[c]}>
            {c} {CATEGORY_NAME[c]} <span className="n">{REQUIREMENTS.filter((r) => r.category === c).length}</span>
          </button>
        ))}
      </div>

      <section className="card table-wrap" style={{ marginBottom: 24 }}>
        <table className="table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Requirement</th>
              <th>Scenarios</th>
              <th>Status</th>
              <th>Where</th>
              <th>Verified by</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <Fragment key={r.id}>
                <tr id={`req-${r.id}`} className="click req-row" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                  <td>
                    <span className="req">{r.id}</span>
                  </td>
                  <td>
                    <b>{r.name}</b>
                    <span className="sub">{r.kind === "functional" ? "Functional" : "Non-functional"}</span>
                  </td>
                  <td className="small">{r.scenarios.join(", ") || "–"}</td>
                  <td>{r.status === "implemented" ? <span className="pill green">Implemented</span> : <span className="pill orange">Partly</span>}</td>
                  <td>
                    {r.where && pageAllowed(r.where, user.role) && r.where !== "/login" ? (
                      <Link to={r.where} onClick={(e) => e.stopPropagation()} className="row small strong" style={{ gap: 4 }}>
                        Open <Icon name="arrowRight" size={14} />
                      </Link>
                    ) : (
                      <span className="small muted">{r.where ? "Other role" : "Server"}</span>
                    )}
                  </td>
                  <td className="small">{r.tests.length} {r.tests.length === 1 ? "test" : "tests"}</td>
                </tr>
                {open === r.id && (
                  <tr className="req-detail">
                    <td />
                    <td colSpan={5}>
                      <div className="grid">
                        <div>
                          <div className="small muted strong">Description</div>
                          <p>{r.description}</p>
                          {r.acceptance && (
                            <>
                              <div className="small muted strong" style={{ marginTop: 10 }}>
                                Acceptance criterion
                              </div>
                              <p>{r.acceptance}</p>
                            </>
                          )}
                        </div>
                        <div>
                          <div className="small muted strong">Automated tests</div>
                          <ul className="small">
                            {r.tests.map((t) => (
                              <li key={t} className="num">
                                {t}
                              </li>
                            ))}
                          </ul>
                          {r.note && (
                            <>
                              <div className="small muted strong" style={{ marginTop: 10 }}>
                                Clarification or deviation
                              </div>
                              <p className="small">{r.note}</p>
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>

      <h2 style={{ marginBottom: 10 }}>Scenarios {meta.demo && <span className="muted small">· shown step by step in the <a href="/present">presentation</a></span>}</h2>
      <div className="kpis" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {SCENARIOS.map((s) => (
          <div key={s.id} className="card kpi">
            <div className="label">
              <span className="req">{s.id}</span>
              <span>{s.who}</span>
            </div>
            <div className="strong" style={{ marginTop: 8, fontSize: 15 }}>
              {s.title}
            </div>
            <p className="small muted" style={{ marginTop: 4 }}>
              {s.steps}
            </p>
          </div>
        ))}
      </div>
    </main>
  );
}
