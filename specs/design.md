# Design – CareFlow Release 1

Refines A1 section 5 (system architecture) into the components, interfaces and decisions of the prototype. Requirement IDs refer to [requirements/](requirements/).

## Architecture

CareFlow is a client-server web application that runs only inside the hospital network. Nurses, doctors and administrators use the web app in a browser on ward tablets, phones and PCs. The simulated monitors send their readings through the same HTTPS API a real monitor would use. The server is one Node.js application in TypeScript.

### Deployment diagram (A1 Figure 6, revised)

Revised after the A1 feedback: the web server and the services are shown *inside* the Node.js application, and the database is reached only through the data access layer.

![A1 Figure 6 v0.5: UML deployment diagram of CareFlow Release 1](../docs/figure-6-deployment-diagram-v0.5.png)

The figure as it appears in A1 version 0.5; its draw.io source is [docs/figure-6-deployment-diagram-v0.5.drawio](../docs/figure-6-deployment-diagram-v0.5.drawio). The flowchart below shows the same deployment with the source files of each part.

```mermaid
flowchart LR
  subgraph clients["Clients «device»"]
    tablet["Ward tablet «browser»<br/>CareFlow web app (React)"]
    phone["Doctor's phone «browser»<br/>CareFlow web app"]
    pc["Administrator PC «browser»<br/>CareFlow web app"]
  end
  sim["Monitor simulator «device»<br/>(24 bedside monitors)"]

  subgraph hospital["Hospital server «device» – hospital network"]
    proxy["Reverse proxy «execution environment»<br/>TLS termination (HTTPS)"]
    subgraph node["Node.js 24 «execution environment»"]
      subgraph app["CareFlow application «artifact» (server/src)"]
        subgraph web["Web server (Express)"]
          api["REST API<br/>http/routes.ts"]
          push["Push channel (WebSocket)<br/>http/push.ts"]
          auth["Sessions, idle timeout,<br/>role checks<br/>http/app.ts, session.ts"]
          static["Web app files<br/>dist/client"]
        end
        subgraph services["Services (services/)"]
          scoring["Scoring and alarms"]
          sched["Escalation scheduler<br/>(every 30 s)"]
          handover["Handover and report"]
          access["Accounts and access log"]
        end
        dal["Data access layer<br/>data/store.ts, data/db.ts"]
      end
    end
    db[("SQLite database file «artifact»<br/>data/careflow.db")]
  end

  tablet -- "HTTPS + WSS" --> proxy
  phone -- "HTTPS + WSS" --> proxy
  pc -- "HTTPS" --> proxy
  sim -- "HTTPS, API key" --> proxy
  proxy -- "HTTP (localhost)" --> web
  web --> services
  services --> dal
  dal -- "SQL (node:sqlite, in process)" --> db
```

| Element | Responsibility | Requirements |
| --- | --- | --- |
| Ward tablet (browser) | Dashboard, alarms with sound, observations, trends, handover, ward report | C1-F2, C1-F4, C1-F6, C2-F1 to C2-F3, C2-F5, C3-F1 to C3-F4 |
| Doctor's phone (browser) | Escalated alarms, trends, closing alarms (layout for small screens) | C1-F6, C2-F1, C2-F4, C2-F5 |
| Administrator PC (browser) | Accounts, monitors, access log filter and export | C1-F1, C4-F3, C4-F4 |
| Monitor simulator (`server/src/simulator.ts`) | 24 monitors, five vital signs every 5 s, each with its own API key | C1-F3 |
| Reverse proxy | TLS for browsers and monitors; the app redirects plain HTTP when `REQUIRE_HTTPS=true` | C5-NF1 |
| REST API (Express) | Web app and all HTTP endpoints | all |
| Push channel (WebSocket) | Pushes alarms and "data changed" notices to open pages; closed with the session | C2-F1, C2-F2, C6-NF1, C4-F1 |
| Sessions and role checks | Sign-in, 15-minute idle timeout, role check on every request and page | C4-F1, C4-F2, C5-NF1 |
| Scoring and alarms | Validates readings, calculates NEWS2, raises alarms | C1-F3, C1-F5, C2-F2 |
| Escalation scheduler | Every 30 s: escalates due alarms, marks stale scores incomplete, prepares handovers, flags overdue items | C2-F4, C3-F1, C3-F3 |
| Handover and report | Summaries, remarks, confirmations, weekly report, CSV | C3-F1 to C3-F4 |
| Accounts and access log | Users, bcrypt hashes, hash-chained append-only access log | C4-F3, C4-F4, C5-NF2 |
| Data access layer | The only place with SQL; transactions | C5-NF2 |
| SQLite database file | All data on the hospital's own server; survives restarts | C5-NF3, C6-NF3 |

### Code structure

```
shared/                 used by server and client
  news2.ts              NEWS2 chart (A1 Table 2), plausible ranges, score calculation
  time.ts               ward time (Europe/Zurich), shifts, ISO weeks
  access.ts             which role may open which page (C4-F2)
  requirements.ts       requirement catalogue shown in the app
  types.ts              DTOs of the API
server/src/
  model.ts              domain model (A1 Figure 5)
  data/                 schema, SQLite wrapper, store (data access layer)
  services/             one service per area; createServices() wires them
  http/                 Express app, routes with role declarations, sessions, WebSocket push
  demo/                 story of the scenarios S1–S4 and the story clock
  simulator.ts          monitor simulator (uses the real API)
  server.ts             entry point and scheduler
client/src/
  lib/                  API client, push channel, router, formatting, preferences
  ui/                   design system components (tiles, charts, modals)
  shell/                sidebar, top bar, search, idle lock
  pages/                one page per route
```

## Domain model

Implemented in `server/src/model.ts` (types) and `server/src/data/schema.ts` (tables). The admission is the "case" that ties all data of a stay together.

```mermaid
classDiagram
  direction LR
  class Patient { patientNumber; familyName; givenName; dateOfBirth; pregnant }
  class Ward { code; name; beds }
  class Admission { bed; admittedAt; dischargedAt }
  class Monitor { serialNumber; type; apiKeyHash; active }
  class MonitorAssignment { assignedAt; endedAt }
  class VitalSignReading { parameter; value; measuredAt; receivedAt }
  class ManualObservation { consciousness; supplementalOxygen; recordedAt }
  class News2Score { status; total; risk; redScore; calculatedAt }
  class Alarm { priority; state; raisedAt; acknowledgedAt; escalatedAt; closedAt; closingNote }
  class Note { text; createdAt }
  class Handover { fromShift; toShift; completedAt }
  class HandoverItem { remark; confirmedAt; flaggedAt }
  class User { username; displayName; role; active }
  class ShiftCheckIn { shiftKey; checkedInAt }
  class AccessLogEntry { seq; at; action; what; prevHash; hash }

  Patient "1" -- "*" Admission
  Ward "1" -- "*" Admission
  Admission "1" -- "*" MonitorAssignment
  Monitor "1" -- "*" MonitorAssignment
  Admission "1" -- "*" VitalSignReading
  Admission "1" -- "*" ManualObservation
  Admission "1" -- "*" News2Score
  News2Score "1" -- "0..1" Alarm : causes
  Admission "1" -- "*" Alarm
  Admission "1" -- "*" Note
  Handover "1" -- "*" HandoverItem
  Admission "1" -- "*" HandoverItem
  User "1" -- "*" ShiftCheckIn
  User "1" -- "*" AccessLogEntry
  Patient "0..1" -- "*" AccessLogEntry
```

## Alarm state machine (A1 Figure 3)

```mermaid
stateDiagram-v2
  [*] --> raised : NEWS2 ≥ 5 or red score (C2-F2)
  raised --> acknowledged : nurse acknowledges (C2-F3)
  raised --> escalated : 10 min without acknowledgement, or NEWS2 ≥ 7 (C2-F4)
  escalated --> acknowledged : nurse acknowledges
  acknowledged --> closed : close with note (C2-F5)
  escalated --> closed : doctor closes with note (C2-F5)
  raised --> closed : NEWS2 below the threshold before anyone acknowledged (automatic note, C2-F5)
  raised --> closed : patient discharged (automatic note)
  acknowledged --> acknowledged : score rises above the threshold again / alert nurses again (C2-F2)
  escalated --> escalated : score rises above the threshold again / alert nurses again (C2-F2)
  closed --> [*]
```

In A1 v0.6 this is Figure 3 ([PNG](../docs/figure-3-alarm-state-machine-v0.6.png), draw.io source [docs/figure-3-alarm-state-machine-v0.6.drawio](../docs/figure-3-alarm-state-machine-v0.6.drawio)). While an alarm is raised and not yet acknowledged, the nurses' tablets repeat the alarm tone every 30 seconds.

While an alarm is open, no second alarm is raised for the admission; a rise from medium to high raises its priority (and escalates it). After closing, a new alarm needs a higher risk level or a score that first fell below 5 (clarification of C2-F2, see [traceability.md](traceability.md#deviations-and-clarifications)).

## Handover sequence (A1 Figure 4)

```mermaid
sequenceDiagram
  participant S as Scheduler (30 s)
  participant H as Handover service
  actor L as Outgoing nurse (Léa)
  actor N as Incoming nurse (Nadia)
  actor A as Head nurse (Andrea)
  S->>H: generateDue() 30 min before shift end
  H-->>L: summary per patient: score, trend, alarms, observations, notes (C3-F1)
  L->>H: remark per patient, ≤ 500 characters (C3-F2)
  N->>H: check in for the next shift
  N->>H: confirm takeover per patient (C3-F3)
  H-->>H: handover completed when all are confirmed
  S->>H: flagOverdue() 30 min after shift start
  H-->>A: unconfirmed items on the head nurse's list
```

## API

All endpoints are under `/api` and answer JSON. The access column is declared next to each route in `server/src/http/routes.ts`; `tests/integration/rbac.test.ts` calls every route with every role. `public` needs no session; `device` needs the monitor's API key in `x-api-key`.

| Method | Path | Access | Requirement |
| --- | --- | --- | --- |
| GET | `/meta` | public | – |
| POST | `/auth/login` | public | C4-F1 |
| POST | `/auth/logout` | public | C4-F1 |
| GET | `/auth/session` | all roles | C4-F1 |
| POST | `/auth/password` | all roles (own password) | C4-F3 |
| POST | `/monitor/readings` | device | C1-F3 |
| GET | `/ward` | nurse, head nurse, doctor | C2-F1 |
| GET | `/admissions/:id` | nurse, head nurse, doctor | C1-F6, C2-F1 |
| GET | `/admissions/:id/trend?hours=6` | nurse, head nurse, doctor | C1-F6 |
| POST | `/admissions` | nurse, head nurse | C1-F2 |
| POST | `/admissions/:id/observations` | nurse, head nurse | C1-F4 |
| POST | `/admissions/:id/notes` | nurse, head nurse, doctor | C3-F1 |
| POST | `/admissions/:id/discharge` | nurse, head nurse | C1-F2 |
| PUT | `/admissions/:id/monitor` | nurse, head nurse | C1-F2 |
| GET | `/monitors/free` | nurse, head nurse | C1-F2 |
| GET | `/alarms?scope=open\|shift\|mine` | nurse, head nurse, doctor | C2-F2, C2-F4 |
| POST | `/alarms/:id/acknowledge` | nurse, head nurse | C2-F3 |
| POST | `/alarms/:id/close` | nurse, head nurse, doctor | C2-F5 |
| GET | `/shifts` | nurse, head nurse, doctor | C2-F4, C3-F3 |
| POST | `/shifts/check-in` | nurse, head nurse, doctor | C2-F4, C3-F3 |
| GET | `/handover?bed=` | nurse, head nurse | C3-F1 |
| PUT | `/handover/items/:id/remark` | nurse, head nurse | C3-F2 |
| POST | `/handover/items/:id/confirm` | nurse, head nurse | C3-F3 |
| GET | `/report?week=2026-W50` | head nurse | C3-F4 |
| GET | `/report.csv?week=` | head nurse | C3-F4 |
| GET, POST | `/users` | admin | C4-F3 |
| PATCH | `/users/:id` | admin | C4-F3 |
| GET, POST | `/monitors` | admin | C1-F1 |
| PATCH | `/monitors/:id` | admin | C1-F1 |
| GET | `/monitors/rejected` | admin | C1-F3 |
| GET | `/access-log?patientId=&from=&to=` | admin | C4-F4 |
| GET | `/access-log.csv` | admin | C4-F4 |
| GET | `/access-log/verify` | admin | C5-NF2 |
| GET | `/access-log/patients` | admin | C4-F4 |
| GET | `/demo` | public (demo mode only) | – |
| POST | `/demo/load`, `/demo/goto`, `/demo/advance`, `/demo/clock` | public (demo mode only) | – |

Errors: `{ "error": "<message for the user>", "code": "<optional>" }` with 400 invalid JSON, 401 not signed in or session expired, 403 role not allowed, 404, 409 conflict with the current state, 422 invalid input, 423 sign-in locked.

**Push channel.** `GET /ws` upgrades to a WebSocket for signed-in users. Messages: `alarm` (raised, priority raised, escalated, recurred when the score rises again while the alarm is open; not sent to administrators), `changed` with topics (`ward`, `alarms`, `handover`, `admission:<id>`, …, coalesced for 150 ms) and `reload` when the demo sets the story to another moment. A connection lives only as long as its session and account: signing out, the 15-minute idle timeout (checked every 15 s) or deactivating the account closes it with code 4401, after which the page shows the sign-in form (C4-F1, C4-F3). Upgrades from a page of another origin are refused.

## Design decisions

| # | Decision | Reason | Requirements |
| --- | --- | --- | --- |
| D1 | One Node.js server in TypeScript, shared code between server and client (`shared/`) | Simple to build, run and test for a pilot; the NEWS2 chart exists once and the client shows exactly what the server calculates | – |
| D2 | **SQLite** (`node:sqlite`, built into Node.js) instead of PostgreSQL | No database server to install for the course; one file on the hospital's server; transactions and triggers are enough for one ward. Moving to PostgreSQL only touches `data/db.ts` and the schema. | C5-NF3, C6-NF3 |
| D3 | Push over WebSocket, polling only as fallback (30 s, 5 s while disconnected) | Alarm latency under 10 s without loading the server with requests | C2-F1, C6-NF1 |
| D4 | Timers on the server (scheduler every 30 s) | Alarms escalate even when every tablet is closed | C2-F4, C3-F3 |
| D5 | Simulator through the real API with per-monitor API keys | Real monitors can replace it without changes on the server | C1-F1, C1-F3 |
| D6 | Access log as an append-only, hash-chained table (database triggers reject UPDATE and DELETE) | A change made outside the app is detected by "Check integrity" | C4-F4, C5-NF2 |
| D7 | Automatic page refreshes (header `x-careflow-refresh: 1`) are not logged as views and do not count as activity | Otherwise the log would get an entry every few seconds per patient and an idle tablet would never lock; opening a page or patient is always logged | C4-F1, C4-F4 |
| D8 | Idle timeout on real time, not on the demo story clock | Moving the story forward during a presentation must not sign everybody out | C4-F1 |
| D9 | React 19 + Vite for the client, IBM Plex Sans bundled with the app | Component-based UI for design D; no font service, so the browser makes no external calls | C5-NF3 |
| D10 | Escalation goes to the doctor checked in for the current shift; without one, the alarm is escalated without a doctor, a banner warns the nurses, and the first doctor who checks in receives it | The ward has one doctor on duty per shift (S2) | C2-F4 |
| D11 | Demo mode with a story clock and a presentation mode at `/present` (all off with `CAREFLOW_DEMO=off`). Each step sets the ward to a story minute by replaying the night through the real services, and the clock then stands still. The app is shown in device frames of its own origin; each frame names its persona in the header `x-careflow-as` | The scenarios S1–S4 happen at night and over two days; a frozen clock keeps the screen stable while the presenters talk, and the frames show the nurse's tablet and the doctor's phone side by side. Only in demo mode may pages be framed (`X-Frame-Options: SAMEORIGIN`) and does the header count; otherwise `DENY` and sign-in as usual | – |
| D12 | Identical consecutive scores are stored once (with `lastCalculatedAt`) | 24 monitors every 5 s would otherwise store 17 000 identical scores per hour | C6-NF2 |

## Testing

| Level | Tool | Location | What |
| --- | --- | --- | --- |
| Unit | Node.js test runner + tsx | `tests/unit/` | NEWS2 chart and boundaries, alarms, handover, report, readings, sign-in, access log, admissions; services on an in-memory database with a manual clock |
| Integration | Node.js test runner + supertest | `tests/integration/` | HTTP API per requirement, every route × every role, non-functional requirements with measurements |
| End-to-end | Playwright (Chromium) | `tests/e2e/` | Scenarios S1–S4 in the real web app, each scene loaded through the demo API |

CI (`.github/workflows/ci.yml`) runs type checks, all tests, the build and `npm audit` on every push and pull request.
