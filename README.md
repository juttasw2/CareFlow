# CareFlow

CareFlow is a prototype of a hospital management system with support for smart medical equipment. Patients book consultations online, nurses watch live vital signs and alarms on a ward dashboard, physicians document care and transfer patients between departments, and a data protection officer audits every access to patient data.

Built for the course *Requirements Engineering for Information Systems* (University of Fribourg), Assignment 2, with specification-driven development (SDD) based on the A1 requirements specification.

## Features

| Area | What you can do | Requirements |
| --- | --- | --- |
| Scheduling | Search free slots, book, reschedule and cancel appointments; request operations and confirm conflict-free OR slots; see bed occupancy | C1-F2 – C1-F7 |
| Smart equipment and monitoring | Register and pair devices, receive vital signs, patient-specific thresholds, alarms with 30 s delay and escalation after 2 and 5 min, live ward dashboard | C2-F1 – C2-F7 |
| Records and transfers | Patient record with notes and orders, transfer workflow with bed reservation, device unpairing and hand-over summary, in-app notifications | C3-F2 – C3-F5 |
| Security and privacy | Login with 10 min idle timeout, need-to-know access, break-the-glass, consent and restricted sections, hash-chained audit log, data export | C4-F1 – C4-F6 |

Full status per requirement: [specs/traceability.md](specs/traceability.md).

## Installation

Requirements: [Node.js](https://nodejs.org/) 22 or newer (includes npm) and Git.

```bash
git clone <repository-url>
cd CareFlow
npm install
```

## Running

```bash
npm run build     # compiles server and client TypeScript
npm start         # http://localhost:3000
```

For development with automatic restart: `npm run dev`.

Open http://localhost:3000 and log in with one of the demo accounts. The password for all accounts is `careflow`.

| User name | Persona | Role |
| --- | --- | --- |
| `anna.keller` | Anna Keller | Patient |
| `lukas.meier` | Dr. Lukas Meier | Physician, Cardiology |
| `sarah.rossi` | Sarah Rossi | Nurse, Cardiology Ward A |
| `eva.schmid` / `nina.huber` | Dr. Eva Schmid / Nina Huber | Physician / nurse, Emergency |
| `lea.fischer` | Lea Fischer | Nurse, Psychiatry |
| `marco.bianchi` | Marco Bianchi | Scheduling office |
| `julia.weber` | Julia Weber | Biomedical engineer |
| `thomas.frei` | Dr. Thomas Frei | Data protection officer |

All data is demo data and is kept in memory: a restart resets the hospital.

### Device simulator

The server simulates the ward device gateway: every paired device sends values every 5 s. On the ward dashboard, choose **Demo: simulate… → SpO₂ drop** for a patient. About 30 s later an alarm appears; if nobody acknowledges it, it escalates to the physician after 2 minutes.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `SESSION_SECRET` | random at start | Secret for session cookies (set it in production) |
| `DEVICE_GATEWAY_KEY` | `dev-gateway-key` | Key the device gateway sends in the `x-device-key` header |
| `SIMULATOR` | on | `off` disables the device simulator |
| `SECURE_COOKIES` | `false` | `true` behind HTTPS |

## Tests

```bash
npm test              # unit + integration tests (Node test runner, supertest)
npm run test:e2e      # end-to-end tests in Chromium (Playwright)
npm run typecheck     # TypeScript checks for server, client and tests
```

Before the first end-to-end run: `npx playwright install chromium`.

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the type checks, all tests and `npm audit` on every push and pull request and uploads the JUnit and Playwright reports. Latest local results: 44 unit, 15 integration and 4 end-to-end tests passed; measured NF-P1 alarm latency 12 ms, NF-P2 p95 response time 72 ms (see [specs/traceability.md](specs/traceability.md)).

## Repository structure

```
CareFlow/
├── specs/                         SDD specifications
│   ├── system-overview.md         goal, users, scenarios, flows, use cases
│   ├── requirements/              FRs per category (fr-c1 … fr-c4) and nfr.md
│   ├── design.md                  architecture, API, design decisions
│   ├── task-planning.md           increments, tasks, demo script
│   └── traceability.md            status, test evidence, deviations
├── server/src/
│   ├── model/domain.ts            domain model (A1 Figure 3)
│   ├── data/                      DataAccess interface, in-memory store, seed data
│   ├── services/                  one service per A1 component (C1–C4)
│   ├── middleware/, routes/       authentication, role checks, REST API
│   ├── app.ts, server.ts          Express app and entry point
│   └── simulator.ts               device gateway simulator
├── client/
│   ├── src/                       TypeScript web client (views per role)
│   └── public/                    index.html, styles.css, compiled js/
├── tests/
│   ├── unit/                      service tests
│   ├── integration/               HTTP API and NFR tests
│   └── e2e/                       Playwright scenarios S1, S3, S4, S5
├── .github/workflows/ci.yml       continuous integration
└── *.pdf, *.txt, *.docx           course materials (lectures, transcripts, A1 template)
```

## Specification-driven development

1. **Specify** – the A1 requirements were converted to Markdown in `specs/requirements/`.
2. **Design** – `specs/design.md` refines the A1 architecture into components, API and decisions.
3. **Tasks** – `specs/task-planning.md` lists the increments.
4. **Implement** – each increment was implemented with the related spec files as AI context.
5. **Verify** – tests reference requirement IDs in their names; `specs/traceability.md` records evidence and deviations.

## Use of AI

<!-- Team: review and adjust this declaration so it matches how you actually worked. -->

This project was co-engineered with Claude (Anthropic) in Claude Code. The AI was used for:

- converting the A1 requirements into the Markdown specifications,
- drafting the technical design and task plan,
- substantial implementation of server, client and tests,
- deriving test cases from the acceptance criteria.

The team reviewed, tested and adapted all results and is responsible for them. Each team member contributed code manually (see the commit history).

## License

MIT – course project, demo data only. Not for clinical use.
