# CareFlow

CareFlow Release 1 is ward monitoring with the National Early Warning Score 2 (NEWS2) for the cardiology ward 3B of Clinique du Lac, a fictional private hospital in Fribourg. Bedside monitors send vital signs; CareFlow calculates NEWS2, shows every patient on one live dashboard sorted by urgency, raises alarms and escalates them to the doctor on duty when no nurse responds, prepares the shift handover, and logs every access to patient data.

Built for the course *Requirements Engineering for Information Systems* (University of Fribourg), Assignment 2, with specification-driven development (SDD) from the A1 requirements specification v0.6. Team: Jutta Swerts, Jelmar Vermeulen.

NEWS2 © Royal College of Physicians 2017, used with acknowledgement. Demo data only; not for clinical use.

## Features

| Area | What you can do | Requirements |
| --- | --- | --- |
| Monitoring and scoring | Register monitors with API keys; admit patients and assign a monitor; receive and validate vital signs; record consciousness and oxygen; NEWS2 per RCP chart; 6- to 24-hour trends | C1-F1 to C1-F6 |
| Alarms and escalation | Live ward dashboard (tiles or list) sorted by score; alarms at NEWS2 ≥ 5 or a red score, with sound; acknowledge; escalation to the doctor on duty after 10 minutes or at NEWS2 ≥ 7; phone view for doctors; close with a required note | C2-F1 to C2-F5 |
| Handover and reporting | Summary per patient 30 minutes before the end of the shift; remarks of the outgoing nurse; confirmation by the incoming nurse; overdue items for the head nurse; weekly ward report with CSV | C3-F1 to C3-F4 |
| Accounts and access | Sign-in with lockout after 5 failures and a 15-minute idle lock; four roles; user administration; hash-chained, append-only access log with filter and CSV export | C4-F1 to C4-F4 |
| Security, privacy, performance | bcrypt passwords, HTTPS enforcement, no external calls, alarm push within milliseconds, fast pages with 24 hours of data, data kept across restarts | C5-NF1 to C6-NF3 |

Every screen shows the IDs of the requirements it implements (switch *Requirement IDs* in the top bar), and the *Requirements* page lists every requirement with its tests. Status and evidence: [specs/traceability.md](specs/traceability.md).

## Installation

Requirements: [Node.js](https://nodejs.org/) 24 (22.13 or newer works; CareFlow uses the built-in `node:sqlite`) and Git.

```bash
git clone https://github.com/juttasw2/CareFlow.git
cd CareFlow
npm install
```

## Running

```bash
npm run build     # builds the web app (Vite) and compiles the server
npm start         # http://localhost:3000
```

For development with hot reload: `npm run dev` (same address).

Open http://localhost:3000 and sign in with a demo account, or click one of the people on the sign-in page. The password for every demo account is `careflow`.

| User name | Persona | Role | Start page |
| --- | --- | --- | --- |
| `lea.fontaine` | Léa Fontaine | Nurse (night shift) | Ward overview |
| `nadia.rossier` | Nadia Rossier | Nurse (early shift) | Ward overview |
| `andrea.baumann` | Andrea Baumann | Head nurse | Ward overview, ward report |
| `jonas.weber` | Dr. Jonas Weber | Doctor on duty | Escalations |
| `thomas.brunner` | Thomas Brunner | Administrator | Users, monitors, access log |

### Presentation mode (demo mode)

Start the server with `npm run present` (production build: the app loads in about 0.1 s instead of several seconds in development mode), then open http://localhost:3000/present, or *Start the presentation* on the sign-in page, or *Presentation* in the sidebar. It is a 12-step talk of about 15 minutes in the three parts the lecturer asked for: an introduction, a live demonstration of the four scenarios of the specification (they follow Paul Rochat through one night) with the NEWS2 algorithm as code excerpt, and a conclusion on the project and the use of AI.

- **→, Space, PageDown** next step; **←, PageUp** back; **F** full screen; **≡** jump to any step. A presenter remote works.
- On a live step the ward is set to that moment of the story (the server replays the night through the real services in about a second, in one database transaction) and the story clock **stands still**, so nothing changes while you talk.
- All device frames start loading on the first step, hidden, so a live step only switches the page.
- The app runs in device frames: Léa's ward tablet, Dr. Weber's phone, the head nurse's and administrator's desktop. Each frame acts as its persona without signing in, and everything in it is clickable. Steps marked *Live* suggest what to click.

| Step | Story time | Shows |
| --- | --- | --- |
| 1–4 Introduction (4–5 min) | – | Problem and goal, main requirements (those shown live in bold), system overview (deployment diagram), NEWS2 |
| 5 S1 Admission | 19:28 | Léa admits Paul to bed 7 (live); his NEWS2 1 appears within seconds |
| 6–8 S2 Alarm and escalation | 02:41–02:51 | NEWS2 2 → 6 and the alarm (live); the code that turns Paul's values into 6 and an alarm, with his values worked through; escalated after 10 min to Dr. Weber's phone, who opens the trend and closes the alarm with a note (live) |
| 9 S3 Handover | 07:00 | Nadia sees the summary and Léa's remarks and confirms (live) |
| 10 S4 Data protection | next day 14:00 | Thomas filters the access log by Paul and exports it (live) |
| 11–12 Conclusion (1–2 min) | – | Test results; the project (done, limits, next) and the use of AI; questions |

The code slide reads the real source file, so the excerpts always match the repository. The presentation is loaded only on `/present`; the app itself does not contain it.

Outside the presentation the app works as usual: sign in as any demo account. Signing in (or restarting the server) starts the story clock again from where the presentation left it, so readings, trends and the 10-minute escalation move with real time.

**PDF handout.** With the server running, `npm run present:pdf` saves all 12 steps as `CareFlow-presentation.pdf`, one page per step and without buttons or click hints (the same view as `/present?export`).

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `CAREFLOW_DB` | `data/careflow.db` | SQLite database file |
| `CAREFLOW_DEMO` | on | `off` starts without the story and the presentation (then `ADMIN_PASSWORD` is required on the first start) |
| `ADMIN_PASSWORD` | – | Password of the first `admin` account when demo mode is off |
| `SIMULATOR` | on | `off` disables the monitor simulator |
| `SESSION_SECRET` | random at start | Secret for session cookies (set it in production) |
| `REQUIRE_HTTPS` | `false` | `true` redirects or refuses plain HTTP (behind the hospital's TLS proxy) |
| `SECURE_COOKIES` | `false` | `true` behind HTTPS |

## Tests

```bash
npm test              # unit and integration tests (Node.js test runner, supertest)
npm run test:e2e      # builds the web app, then scenarios S1–S4 in Chromium (Playwright)
npm run typecheck     # TypeScript checks for server, client and tests
```

Before the first end-to-end run: `npx playwright install chromium` (or use an installed Chrome with `PW_CHANNEL=chrome`).

Latest local run: 131 unit, 46 integration and 7 end-to-end tests passed. Measured alarm latency (C6-NF1): p95 18 ms; dashboard with 2 million readings under load (C6-NF2): median 10 ms. GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs type checks, all tests, the build and `npm audit` on every push and pull request.

## Repository structure

```
CareFlow/
├── specs/                         SDD specifications
│   ├── system-overview.md         goal or product vision, personas, scenarios, flows, use cases
│   ├── requirements/              fr-c1 … fr-c4 and nfr.md (match shared/requirements.ts)
│   ├── design.md                  deployment diagram, domain model, API, design decisions
│   ├── task-planning.md           increments, tasks, demo script
│   └── traceability.md            status, test evidence, deviations, A1 feedback
├── docs/                          revised A1 figures: Figure 3 alarm state machine, Figure 6 deployment (draw.io source and PNG)
├── shared/                        NEWS2, ward time and shifts, access rules, requirement catalogue, API types
├── server/src/
│   ├── model.ts                   domain model (A1 Figure 5)
│   ├── data/                      SQLite schema and data access layer
│   ├── services/                  scoring, alarms, ward, handover, report, auth, access log, …
│   ├── http/                      Express app, routes with roles, sessions, WebSocket push
│   ├── demo/                      demo data: story of S1–S4 and the story clock (off with CAREFLOW_DEMO=off)
│   ├── simulator.ts               monitor simulator
│   └── server.ts                  entry point and escalation scheduler
├── client/                        React web app (design D), built with Vite
│   └── src/present/               presentation for the A2 talk only (slides and live steps), not part of Release 1
├── scripts/                       PDF export of the presentation
├── tests/
│   ├── unit/                      services and NEWS2
│   ├── integration/               HTTP API, roles, non-functional requirements
│   └── e2e/                       Playwright scenarios S1–S4
└── .github/workflows/ci.yml       continuous integration
```

## Specification-driven development

1. **Specify** – the A1 v0.6 requirements are in `specs/requirements/` and, for the app, in `shared/requirements.ts`.
2. **Design** – `specs/design.md` refines the A1 architecture into components, API and decisions.
3. **Tasks** – `specs/task-planning.md` lists the increments.
4. **Implement** – each increment was implemented with the related spec files as AI context.
5. **Verify** – test names carry the requirement IDs; `specs/traceability.md` records the evidence and every deviation.

## Use of AI

This project was co-engineered with Claude (Anthropic) in Claude Code, with additional code review and polish assisted by Gemini in Antigravity. AI was used for:

- converting the A1 requirements into the Markdown specifications,
- drafting the technical design and the task plan,
- implementing large parts of the server, the web app in design D and the tests,
- deriving test cases from the acceptance criteria and reviewing code, security and documentation.

The team chose the design direction, reviewed, tested and adapted all results, and is responsible for them. Each team member contributed code (see the commit history).

## License

MIT – course project with demo data only. Not for clinical use.
