import type { ReactNode } from "react";
import { REQUIREMENTS } from "../../../shared/requirements";
import { VERIFICATION } from "../../../shared/verification";
import news2Source from "../../../shared/news2.ts?raw";
import alarmsSource from "../../../server/src/services/alarms.ts?raw";
import alarmsTestSource from "../../../tests/unit/alarms.test.ts?raw";
import alarmsSpec from "../../../specs/requirements/fr-c2-alarms.md?raw";
import { Icon, Logo, type IconName } from "../ui/Icon";
import { CodeBlock, excerpt } from "./code";
import type { SlideId } from "./steps";

/** Slides of the presentation, in design D. Content from specs/system-overview.md, design.md and traceability.md. */
export function Slide({ id }: { id: SlideId }) {
  switch (id) {
    case "title":
      return <TitleSlide />;
    case "problem":
      return <ProblemSlide />;
    case "news2":
      return <News2Slide />;
    case "architecture":
      return <ArchitectureSlide />;
    case "code-alarm":
      return <CodeAlarmSlide />;
    case "code-trace":
      return <CodeTraceSlide />;
    case "verification":
      return <VerificationSlide />;
    case "ai":
      return <AiSlide />;
    case "end":
      return <EndSlide />;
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

function TitleSlide() {
  return (
    <section className="slide slide-title-page">
      <div className="title-left">
        <div className="row" style={{ gap: 14 }}>
          <Logo size={56} />
          <span className="brand">CareFlow</span>
        </div>
        <h1>See which patient needs you, before it is too late.</h1>
        <p className="lead">Release 1: ward monitoring with the National Early Warning Score 2 for the cardiology ward 3B of Clinique du Lac.</p>
        <div className="title-meta">
          <span>Jutta Swerts · Jelmar Vermeulen</span>
          <span>Requirements Engineering for Information Systems · University of Fribourg · Assignment 2</span>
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

function ProblemSlide() {
  const problems: { icon: IconName; title: string; text: string }[] = [
    { icon: "users", title: "1 nurse, up to 8 patients", text: "Vital signs are measured in rounds every few hours; in between, a deterioration can go unnoticed." },
    { icon: "bell", title: "Alarms stay in the room", text: "Bedside monitors alarm only where the patient is, not where the nurse is." },
    { icon: "clipboard", title: "Handover on paper", text: "At every change of shift, details get lost between the outgoing and the incoming nurse." },
  ];
  return (
    <Frame kicker="Clinique du Lac · cardiology ward 3B" title="The problem and the goal">
      <div className="slide-grid three">
        {problems.map((p) => (
          <div key={p.title} className="slide-card">
            <span className="slide-icon">
              <Icon name={p.icon} size={22} />
            </span>
            <h3>{p.title}</h3>
            <p>{p.text}</p>
          </div>
        ))}
      </div>
      <div className="slide-goal">
        <span className="pill blue plain">Goal of Release 1</span>
        <p>
          A web app that lets the nurses and doctors of one ward <b>see which patients are deteriorating</b>, <b>raises an alarm</b> when the early warning
          score rises, <b>escalates</b> it to the doctor on duty when nobody responds, and <b>supports the handover</b>.
        </p>
      </div>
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
    <Frame kicker="UML deployment diagram, revised after the A1 feedback" title="Architecture" className="arch-slide">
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
    <Frame kicker={`Test run of ${VERIFICATION.date} · repeated by CI on every push`} title="Every requirement, tested">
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
        <li>The scenarios S1 to S4 run as end-to-end tests in a real browser.</li>
        <li>The load test found a slow dashboard (1.2 s with 2 million readings); fixed to 10 ms.</li>
        {partial.map((r) => (
          <li key={r.id}>
            Partly: {r.id} {r.name}. {r.note}
          </li>
        ))}
      </ul>
    </Frame>
  );
}

function CodeAlarmSlide() {
  const level = excerpt("shared/news2.ts", news2Source, "export function alarmLevel");
  const escalate = excerpt("server/src/services/alarms.ts", alarmsSource, "escalateDue(): number", 1);
  return (
    <Frame kicker="Code excerpt · what happened in S2" title="From a score to an alarm to the doctor" className="code-slide">
      <div className="code-layout">
        <div className="code-stack">
          <CodeBlock ex={level} note="shared by server and browser" />
          <CodeBlock ex={escalate} note="AlarmService" />
        </div>
        <ol className="code-steps">
          <li>
            <b>Every 5 s</b> a monitor sends its values; the server calculates NEWS2 and asks <code>alarmLevel</code>: 5 or 6 or a red score is medium, 7 or more
            is high.
          </li>
          <li>
            <b>Every 30 s</b> a timer on the server runs <code>escalateDue</code>: an alarm raised more than 10 minutes ago and not acknowledged goes to the doctor
            on duty.
          </li>
          <li>
            <b>At once</b> the change is pushed over the WebSocket to every tablet and to the doctor's phone.
          </li>
        </ol>
      </div>
    </Frame>
  );
}

/** Description and acceptance criteria of a requirement, read from its Markdown spec. */
function specOf(markdown: string, id: string) {
  const section = markdown.replace(/\r\n/g, "\n").split(/\n## /).find((s) => s.startsWith(id)) ?? "";
  const field = (name: string) => section.match(new RegExp(`\\*\\*${name}:\\*\\* (.*)`))?.[1] ?? "";
  return { title: section.split("\n")[0].replace(/^.*?– /, ""), description: field("Description"), criteria: field("Acceptance criteria") };
}

function CodeTraceSlide() {
  const spec = specOf(alarmsSpec, "C2-F4");
  const test = excerpt("tests/unit/alarms.test.ts", alarmsTestSource, 'it("escalates a medium alarm after 10 minutes');
  return (
    <Frame kicker="Specification-driven development" title="One requirement, from spec to test" className="code-slide">
      <div className="trace-layout">
        <div className="slide-card spec-card">
          <span className="code-file">specs/requirements/fr-c2-alarms.md</span>
          <h3>
            <span className="req-chip">C2-F4</span> {spec.title}
          </h3>
          <p>{spec.description}</p>
          <p className="spec-criteria">
            <b>Acceptance criteria.</b> {spec.criteria}
          </p>
        </div>
        <CodeBlock ex={test} note="named after the requirement" />
      </div>
      <div className="trace-chain">
        <span>
          <Icon name="file" size={16} /> Spec <code>fr-c2-alarms.md</code>
        </span>
        <Icon name="arrowRight" size={16} />
        <span>
          <Icon name="pencil" size={16} /> Code <code>AlarmService.escalateDue</code>
        </span>
        <Icon name="arrowRight" size={16} />
        <span>
          <Icon name="checkCircle" size={16} /> Test <code>alarms.test.ts › C2-F4</code>
        </span>
        <Icon name="arrowRight" size={16} />
        <span>
          <Icon name="list" size={16} /> Evidence <code>traceability.md</code>, run by CI on every push
        </span>
      </div>
    </Frame>
  );
}

function AiSlide() {
  const flow = ["Specify", "Design", "Plan", "Implement", "Verify"];
  return (
    <Frame kicker="Co-engineering with Claude Code · declared in the README" title="Use of AI">
      <div className="ai-flow">
        {flow.map((f, i) => (
          <span key={f}>
            {f}
            {i < flow.length - 1 && <Icon name="arrowRight" size={16} />}
          </span>
        ))}
        <em>each task given to the AI with its spec files as context</em>
      </div>
      <div className="slide-grid three">
        <div className="slide-card">
          <h3>The AI did</h3>
          <ul>
            <li>A1 requirements turned into Markdown specs</li>
            <li>First drafts of the design and the task plan</li>
            <li>Most of the code and the tests, one task at a time</li>
          </ul>
        </div>
        <div className="slide-card">
          <h3>We did</h3>
          <ul>
            <li>Scope, priorities and the design direction</li>
            <li>Reviewed, ran and tested every change</li>
            <li>Decided on every deviation from A1</li>
          </ul>
        </div>
        <div className="slide-card">
          <h3>What we learned</h3>
          <ul>
            <li>Precise specs give precise code</li>
            <li>Tests catch what reviews miss: a slow dashboard, a contradiction in our own A1 scenario</li>
            <li>We must understand all of it ourselves</li>
          </ul>
        </div>
      </div>
    </Frame>
  );
}

function EndSlide() {
  return (
    <section className="slide slide-end">
      <Logo size={64} />
      <h1>Thank you. Questions?</h1>
      <p className="lead">The app is still running: we can show any requirement live. Every screen shows its requirement IDs.</p>
    </section>
  );
}
