import type { ReactNode } from "react";
import { CATEGORY_NAME, REQUIREMENTS, type RequirementCategory } from "../../../shared/requirements";
import { VERIFICATION } from "../../../shared/verification";
import { alarmLevel, riskOf, scoreConsciousness, scoreOxygen, scoreVital } from "../../../shared/news2";
import news2Source from "../../../shared/news2.ts?raw";
import { Icon, Logo, type IconName } from "../ui/Icon";
import { CodeBlock, excerpt, lines as sourceLines } from "./code";
import { STEPS, type SlideId } from "./steps";

/** Slides of the presentation, in design D. Content from specs/system-overview.md, design.md and traceability.md. */
export function Slide({ id }: { id: SlideId }) {
  switch (id) {
    case "title":
      return <TitleSlide />;
    case "requirements":
      return <RequirementsSlide />;
    case "news2":
      return <News2Slide />;
    case "architecture":
      return <ArchitectureSlide />;
    case "code-news2":
      return <CodeNews2Slide />;
    case "verification":
      return <VerificationSlide />;
    case "conclusion":
      return <ConclusionSlide />;
  }
}

function Frame({ kicker, title, children, className = "" }: { kicker?: string; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`slide ${className}`}>
      {kicker && <div className="slide-kicker">{kicker}</div>}
      <h1 className="slide-title">{title}</h1>
      {children}
    </section>
  );
}

function MiniTile({ score, tone, name, bed }: { score: number; tone: "low" | "medium" | "high" | "red"; name: string; bed: number }) {
  return (
    <div className={`mini-tile ${tone}`}>
      <span className="small muted">Bed {bed}</span>
      <b>{name}</b>
      <span className={`mini-score ${tone}`}>{score}</span>
    </div>
  );
}

const PROBLEMS: { icon: IconName; text: string }[] = [
  { icon: "users", text: "1 nurse for up to 8 patients; vital signs checked in rounds every few hours" },
  { icon: "bell", text: "Bedside alarms stay in the room, not where the nurse is" },
  { icon: "clipboard", text: "Handover on paper: details get lost at every change of shift" },
];

function TitleSlide() {
  return (
    <section className="slide slide-title-page">
      <div className="title-left">
        <div className="row" style={{ gap: 14 }}>
          <Logo size={48} />
          <span className="brand">CareFlow</span>
        </div>
        <h1>See which patient needs you, before it is too late.</h1>
        <ul className="title-problems">
          {PROBLEMS.map((p) => (
            <li key={p.text}>
              <Icon name={p.icon} size={18} />
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
        <p className="title-goal">
          <b>Goal of Release 1:</b> a web app for cardiology ward 3B of Clinique du Lac that scores every patient with NEWS2, <b>raises an alarm</b> when
          the score rises, <b>escalates</b> to the doctor on duty when nobody reacts and <b>supports the handover</b>.
        </p>
        <div className="title-meta">
          <span>Jutta Swerts · Jelmar Vermeulen</span>
          <span>Requirements Engineering for Information Systems · University of Fribourg · Assignment&nbsp;2</span>
        </div>
      </div>
      <div className="title-right" aria-hidden="true">
        <MiniTile bed={7} name="Rochat, Paul" score={6} tone="medium" />
        <MiniTile bed={3} name="Dubois, Hélène" score={4} tone="low" />
        <MiniTile bed={12} name="Bernasconi, Marco" score={3} tone="red" />
        <MiniTile bed={5} name="Favre, Jean" score={1} tone="low" />
      </div>
    </section>
  );
}

/** Requirements shown live in the demo: taken from the live steps, so the slide cannot drift from the script. */
const SHOWN_LIVE = new Set(STEPS.flatMap((s) => (s.kind === "live" ? (s.reqs ?? []) : [])));

function RequirementsSlide() {
  const categories = Object.keys(CATEGORY_NAME) as RequirementCategory[];
  const fr = REQUIREMENTS.filter((r) => r.kind === "functional").length;
  const nfr = REQUIREMENTS.length - fr;
  const done = REQUIREMENTS.filter((r) => r.status === "implemented").length;
  return (
    <Frame
      kicker={`A1 specification v0.6 · ${fr} functional and ${nfr} non-functional requirements · ${done} implemented, ${REQUIREMENTS.length - done} partly`}
      title="Main requirements"
      className="req-slide"
    >
      <div className="req-grid">
        {categories.map((c) => (
          <div key={c} className="slide-card req-cat">
            <h3>
              {c} {CATEGORY_NAME[c]}
            </h3>
            <ul>
              {REQUIREMENTS.filter((r) => r.category === c).map((r) => (
                <li key={r.id} className={SHOWN_LIVE.has(r.id) ? "live" : ""}>
                  <span className="req-id">{r.id}</span> {r.name}
                  {r.status === "partial" && <em> (partly)</em>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="slide-note req-legend">
        <b className="req-live-mark">Bold</b>: shown live in the demo of scenarios S1 to S4. Every screen of the app shows the IDs of its requirements.
      </p>
    </Frame>
  );
}

function News2Slide() {
  const params: { icon: IconName; label: string }[] = [
    { icon: "wind", label: "Respiration rate" },
    { icon: "activity", label: "Oxygen saturation" },
    { icon: "stethoscope", label: "Supplemental oxygen" },
    { icon: "heart", label: "Systolic blood pressure" },
    { icon: "activity", label: "Pulse" },
    { icon: "eye", label: "Consciousness" },
    { icon: "thermometer", label: "Temperature" },
  ];
  return (
    <Frame kicker="Royal College of Physicians, 2017" title="NEWS2 in one slide">
      <div className="news-params">
        {params.map((p, i) => (
          <div key={p.label} className={i === 2 || i === 5 ? "manual" : ""}>
            <Icon name={p.icon} size={20} />
            <span>{p.label}</span>
          </div>
        ))}
      </div>
      <p className="slide-note">
        Each parameter scores 0 to 3. Five come from the monitor every 5 seconds; <span className="manual-mark">oxygen and consciousness</span> are entered by
        the nurse.
      </p>
      <div className="news-bands">
        <div className="band low">
          <b>0 – 4</b>
          <span>Low risk</span>
        </div>
        <div className="band red">
          <b>3 in one</b>
          <span>Red score: alarm</span>
        </div>
        <div className="band medium">
          <b>5 – 6</b>
          <span>Medium: alarm</span>
        </div>
        <div className="band high">
          <b>7 +</b>
          <span>High: doctor at once</span>
        </div>
      </div>
      <div className="slide-grid three compact">
        <div className="slide-card">
          <h3>Escalation</h3>
          <p>Not acknowledged within 10 minutes → the doctor on duty is paged.</p>
        </div>
        <div className="slide-card">
          <h3>Values missing</h3>
          <p>A value older than 15 minutes makes the score incomplete: no false all-clear.</p>
        </div>
        <div className="slide-card">
          <h3>Not applicable</h3>
          <p>Under 16 or pregnant: vital signs are shown without a score.</p>
        </div>
      </div>
    </Frame>
  );
}

function Box({ title, sub, children, tone = "" }: { title: string; sub?: string; children?: ReactNode; tone?: string }) {
  return (
    <div className={`arch-box ${tone.split(" ").filter(Boolean).map((t) => `arch-${t}`).join(" ")}`}>
      <div className="arch-head">
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function ArchitectureSlide() {
  return (
    <Frame kicker="UML deployment diagram, revised after the A1 feedback" title="System overview" className="arch-slide">
      <div className="arch">
        <div className="arch-col">
          <Box title="Ward tablet" sub="«browser»" tone="client" />
          <Box title="Doctor's phone" sub="«browser»" tone="client" />
          <Box title="Administrator PC" sub="«browser»" tone="client" />
          <Box title="Monitor simulator" sub="24 monitors, API keys" tone="client" />
        </div>
        <div className="arch-arrow">
          <span>HTTPS</span>
          <span>WebSocket</span>
          <Icon name="arrowRight" size={28} />
        </div>
        <Box title="Hospital server" sub="«device» · hospital network only" tone="device">
          <Box title="Reverse proxy" sub="TLS" tone="env small" />
          <Box title="Node.js 24" sub="«execution environment»" tone="env">
            <Box title="CareFlow application" sub="TypeScript" tone="app">
              <div className="arch-row">
                <Box title="Web server (Express)" tone="part">
                  <ul>
                    <li>REST API</li>
                    <li>Push channel (WebSocket)</li>
                    <li>Sessions and role checks</li>
                  </ul>
                </Box>
                <Box title="Services" tone="part">
                  <ul>
                    <li>Scoring and alarms</li>
                    <li>Escalation scheduler, every 30 s</li>
                    <li>Handover and report</li>
                    <li>Accounts and access log</li>
                  </ul>
                </Box>
              </div>
              <Box title="Data access layer" sub="the only place with SQL" tone="part" />
            </Box>
          </Box>
          <Box title="SQLite database file" sub="node:sqlite · survives restarts" tone="db" />
        </Box>
      </div>
      <div className="arch-decisions">
        <span>
          <Icon name="bell" size={14} /> Push, not polling: alarms on screen in milliseconds
        </span>
        <span>
          <Icon name="clock" size={14} /> Timers on the server: escalation works with every tablet closed
        </span>
        <span>
          <Icon name="monitor" size={14} /> Simulator through the real API: real monitors need no change
        </span>
        <span>
          <Icon name="shield" size={14} /> No cloud, no external calls (C5-NF3)
        </span>
      </div>
    </Frame>
  );
}

function VerificationSlide() {
  const fr = REQUIREMENTS.filter((r) => r.kind === "functional");
  const nfr = REQUIREMENTS.filter((r) => r.kind === "non-functional");
  const partial = REQUIREMENTS.filter((r) => r.status === "partial");
  const t = VERIFICATION.tests;
  return (
    <Frame kicker={`Test run of ${VERIFICATION.date} · GitHub Actions runs every test on every push`} title="Every requirement, tested">
      <div className="kpi-row">
        <div className="kpi-big">
          <b className="num">{fr.length}</b>
          <span>functional requirements</span>
        </div>
        <div className="kpi-big">
          <b className="num">{nfr.length}</b>
          <span>non-functional, measured</span>
        </div>
        <div className="kpi-big">
          <b className="num">{t.unit + t.integration + t.e2e}</b>
          <span>
            automated tests: {t.unit} unit, {t.integration} integration, {t.e2e} end-to-end
          </span>
        </div>
        <div className="kpi-big ok">
          <b className="num">0</b>
          <span>failing</span>
        </div>
      </div>
      <div className="measure-grid">
        {VERIFICATION.measured.map((m) => (
          <div key={m.id} className="measure">
            <span className="req-chip">{m.id}</span>
            <span className="label">{m.label}</span>
            <b className="num">{m.value}</b>
            <span className="muted small">limit {m.limit}</span>
          </div>
        ))}
      </div>
      <ul className="slide-bullets">
        <li>Every API route called with every role: the right ones get in, the others get 403 (C4-F2).</li>
        <li>Test cases derived with AI from the A1 acceptance criteria and named after their requirement; S1 to S4 run end-to-end in a real browser.</li>
        <li>The load test found a slow dashboard (1.2 s with 2 million readings); fixed to 10 ms.</li>
        <li>Results documented in specs/traceability.md and as JUnit and Playwright reports of every CI run.</li>
        {partial.map((r) => (
          <li key={r.id}>
            Partly: {r.id} {r.name}. {r.note}
          </li>
        ))}
      </ul>
    </Frame>
  );
}


/** Paul Rochat at 02:40 in scenario S2 (server/src/demo/story.ts); points calculated with the real functions. */
const PAUL = { respirationRate: 23, oxygenSaturation: 92, systolicBP: 118, pulse: 112, temperature: 37.9, supplementalOxygen: false, alert: true };

const RR_BANDS = [
  { label: "≤ 8", points: 3 },
  { label: "9 – 11", points: 1 },
  { label: "12 – 20", points: 0 },
  { label: "21 – 24", points: 2 },
  { label: "≥ 25", points: 3 },
];

function CodeNews2Slide() {
  const score = excerpt("shared/news2.ts", news2Source, "export function scoreVital");
  const total = sourceLines("shared/news2.ts", news2Source, "const total = parameters.reduce", 2);
  const level = excerpt("shared/news2.ts", news2Source, "export function alarmLevel");
  const rows: { label: string; value: string; points: number }[] = [
    { label: "Respiration rate", value: `${PAUL.respirationRate} /min`, points: scoreVital("respirationRate", PAUL.respirationRate) },
    { label: "SpO₂", value: `${PAUL.oxygenSaturation} %`, points: scoreVital("oxygenSaturation", PAUL.oxygenSaturation) },
    { label: "Air or oxygen", value: PAUL.supplementalOxygen ? "Oxygen" : "Air", points: scoreOxygen(PAUL.supplementalOxygen) },
    { label: "Systolic BP", value: `${PAUL.systolicBP} mmHg`, points: scoreVital("systolicBP", PAUL.systolicBP) },
    { label: "Pulse", value: `${PAUL.pulse} /min`, points: scoreVital("pulse", PAUL.pulse) },
    { label: "Consciousness", value: PAUL.alert ? "Alert" : "Confused", points: scoreConsciousness(PAUL.alert ? "alert" : "confusion") },
    { label: "Temperature", value: `${PAUL.temperature.toFixed(1)} °C`, points: scoreVital("temperature", PAUL.temperature) },
  ];
  const sum = rows.reduce((a, r) => a + r.points, 0);
  const red = rows.some((r) => r.points === 3);
  const lvl = alarmLevel({ status: "complete", total: sum, redScore: red });
  return (
    <Frame kicker="Code excerpt · shared/news2.ts · one implementation for server and browser" title="How NEWS2 turned Paul's values into 6" className="code-slide">
      <div className="news-code">
        <div className="code-stack">
          <CodeBlock ex={score} note="1 · a value gets 0 to 3 points from its chart row" />
          <CodeBlock ex={total} note="2 · add up; one parameter at 3 is a red score" />
          <CodeBlock ex={level} note="3 · the alarm rule" />
        </div>
        <div className="news-example">
          <div className="chart-row">
            <span className="small muted">Chart row for the respiration rate, Paul has {PAUL.respirationRate}:</span>
            <div className="chart-bands">
              {RR_BANDS.map((b) => (
                <span key={b.label} className={`chart-band p${b.points}${b.label === "21 – 24" ? " hit" : ""}`}>
                  <span>{b.label}</span>
                  <b>{b.points}</b>
                </span>
              ))}
            </div>
          </div>
          <table className="news-table">
            <thead>
              <tr>
                <th>Paul at 02:40</th>
                <th>Value</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className={r.points > 0 ? "scored" : ""}>
                  <td>{r.label}</td>
                  <td className="num">{r.value}</td>
                  <td className="num">{r.points}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>NEWS2 total · {riskOf(sum)} risk{red ? " · red score" : ""}</td>
                <td className="num">{sum}</td>
              </tr>
            </tfoot>
          </table>
          <p className="news-verdict">
            Respiration {PAUL.respirationRate}, SpO₂ {PAUL.oxygenSaturation} and pulse {PAUL.pulse} each add 2 points → total {sum}. Because {sum} is 5 or 6,{" "}
            <code>alarmLevel</code> returns {lvl}: a <b>medium alarm</b> on every tablet; not acknowledged in 10 minutes, it goes to the doctor on duty.
          </p>
        </div>
      </div>
    </Frame>
  );
}

function ConclusionSlide() {
  const done = REQUIREMENTS.filter((r) => r.status === "implemented").length;
  const t = VERIFICATION.tests;
  return (
    <Frame kicker="Conclusion · use of AI declared in the README" title="What we built, and how" className="conclusion-slide">
      <div className="slide-grid two">
        <div className="slide-card">
          <h3>The project</h3>
          <ul>
            <li>
              <b>Done:</b> scenarios S1 to S4 work end to end; {done} of {REQUIREMENTS.length} requirements implemented, {t.unit + t.integration + t.e2e}{" "}
              automated tests.
            </li>
            <li>
              <b>Limits of the prototype:</b> one ward; HTTPS comes from the hospital's reverse proxy; one outgoing nurse per handover; a simulator instead
              of real monitors.
            </li>
            <li>
              <b>Next:</b> connect real monitors, several wards, and a pilot with the night shift of ward 3B.
            </li>
          </ul>
        </div>
        <div className="slide-card">
          <h3>Use of AI: co-engineering with Claude Code, review also with Gemini</h3>
          <ul>
            <li>
              <b>The AI</b> turned A1 into Markdown specs, drafted design and plan, wrote most of the code and derived the tests from the acceptance criteria,
              one task at a time with its spec files as context.
            </li>
            <li>
              <b>We</b> set scope and design, decided every deviation from A1, and reviewed, ran and tested every change.
            </li>
            <li>
              <b>Learned:</b> precise specs give precise code; tests catch what reviews miss (a slow dashboard, a contradiction in our A1 scenario); we must
              understand all of it ourselves.
            </li>
          </ul>
        </div>
      </div>
      <div className="conclusion-end">
        <Logo size={36} />
        <b>Thank you. Questions?</b>
        <span className="muted">The app keeps running: we can show any requirement live.</span>
      </div>
    </Frame>
  );
}
