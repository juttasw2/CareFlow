# Technical Design – CareFlow Prototype

Refines the A1 architecture (Figure 5) into an implementable design for the selected requirements (see [system-overview.md](system-overview.md)).

## Architecture

CareFlow follows the n-tier web architecture of lecture L9: web client (browser), web server (Node.js + Express), application services, data tier. The A1 services are kept as separate TypeScript classes inside one Node.js process (a *modular monolith*); they can later be split into separate services behind the API gateway without changing their interfaces.

```mermaid
flowchart TB
  subgraph Client["Web client (browser) – client/src"]
    UI["Role-based views<br/>patient · nurse · physician · admin · engineer · DPO"]
  end
  subgraph Server["Node.js / Express – server/src"]
    API["REST API /api/*<br/>routes/api.ts"]
    MW["Session auth + role check<br/>middleware/auth.ts"]
    subgraph Services["Application services – services/"]
      SCH["SchedulingService (C1)"]
      DEV["DeviceService (C2)"]
      MON["MonitoringService (C2)"]
      EHR["EhrService (C3)"]
      TRF["TransferService (C3)"]
      NOT["NotificationService (C3-F3)"]
      ACC["AccessControlService (C4)"]
      AUD["AuditService (C4-F5)"]
      POR["PortalService (C4)"]
    end
    JOBS["Background jobs<br/>escalation 5 s · reminders/maintenance 60 s"]
  end
  subgraph Data["Data tier – data/"]
    DA["DataAccess interface"]
    MEM["InMemoryDataAccess (prototype)"]
    PG["PostgreSQL implementation (planned)"]
  end
  GW["Device gateway (simulated)<br/>simulator.ts"]
  UI -- "HTTPS / JSON (fetch)" --> API
  API --> MW --> Services
  GW -- "POST /api/device-data<br/>x-device-key" --> API
  Services --> DA
  DA -.-> MEM
  DA -.-> PG
  JOBS --> MON
  JOBS --> SCH
  JOBS --> DEV
```

### Mapping to the A1 architecture (Figure 5)

| A1 component | Prototype |
| --- | --- |
| Patient portal, staff web client, nursing app, ward dashboard | One responsive web client with role-specific views |
| API gateway | Express app: security headers, JSON parsing, session, routing (`app.ts`) |
| Identity provider | `AuthService` with bcrypt passwords and server-side sessions (SSO/2FA deferred) |
| Scheduling / EHR / Monitoring / Device management / Notification / Consent and audit services | Service classes in `server/src/services` |
| Device gateway per ward | `DeviceSimulator` + `POST /api/device-data` |
| Integration engine (HL7 FHIR) | Deferred |
| Clinical database, time-series store, audit log store | `DataAccess` collections; the audit log is an `AppendOnlyLog` |

## Module structure

```
server/src/
  model/domain.ts        domain model (A1 Figure 3) – framework independent
  data/data-access.ts    DataAccess + Collection<T> + AppendOnlyLog<T> interfaces
  data/in-memory.ts      in-memory implementation
  data/seed.ts           demo hospital (personas and scenarios of A1)
  services/*.ts          one service per A1 component / requirement category
  middleware/auth.ts     requireAuth, requireRole
  routes/api.ts          REST endpoints grouped by C1–C4
  app.ts                 Express app (createApp) – used by server and tests
  server.ts              entry point, background jobs, simulator
  simulator.ts           device gateway simulator for demos
client/src/
  api.ts                 typed fetch wrapper
  dom.ts                 small DOM helpers (no framework)
  main.ts                login, navigation per role, hash router
  views/*.ts             one module per area
tests/unit, tests/integration, tests/e2e
```

## Domain model

`server/src/model/domain.ts` implements the classes of A1 Figure 3 as TypeScript interfaces: `Patient`, `User` (staff roles as `Role` enum), `Department`, `Ward`, `Bed`, `Case`, `ClinicalNote`, `Order`, `Slot`, `Appointment`, `Operation`, `OperatingRoom`, `MedicalDevice`, `DevicePairing`, `Observation`, `AlarmThreshold`, `Alarm`, `Transfer`, `Consent`, `AuditLogEntry`, `Notification`.

Changes compared with A1 Figure 3:

- `Slot` added: bookable consultation time of a physician (A1 modelled only `Appointment`).
- `EmergencyAccess` added: the 24 h grant created by break-the-glass (C4-F4).
- `HealthRecord` is not a separate entity; the record is the set of notes, orders, observations and alarms of a patient.

## API

All endpoints are under `/api`, exchange JSON and require a session unless stated otherwise. Errors return `{ "error": "...", "details": ... }` with status 401, 403, 404, 409 or 422.

| Method and path | Roles | Requirement |
| --- | --- | --- |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | all (login public) | C4-F1 |
| `GET /notifications`, `POST /notifications/:id/read` | all | C3-F3 |
| `GET /slots?departmentId&physicianId&from&to` | all | C1-F2 |
| `GET /appointments`, `POST /appointments` | patient, admin, physician | C1-F3 |
| `POST /appointments/:id/reschedule`, `DELETE /appointments/:id` | patient (own), admin, physician | C1-F4 |
| `GET /wards`, `GET /wards/:id/beds` | staff | C1-F7 |
| `GET /operations`, `POST /operations` | physician, admin | C1-F5 |
| `GET /operations/:id/proposals`, `POST /operations/:id/schedule` | admin | C1-F6 |
| `GET /devices`, `POST /devices` | engineer (register), clinical (read) | C2-F1, C2-F6 |
| `POST /devices/:id/pair`, `POST /devices/:id/unpair` | nurse, physician | C2-F2 |
| `POST /device-data` | device gateway (header `x-device-key`) | C2-F3 |
| `GET/PUT /patients/:id/thresholds` | clinical team | C2-F4 |
| `GET /alarms`, `POST /alarms/:id/acknowledge` | nurse, physician | C2-F5 |
| `GET /wards/:id/dashboard` | nurse, physician of the ward | C2-F7 |
| `GET /patients`, `GET /patients/:id`, `POST /patients/:id/notes`, `POST /patients/:id/orders` | clinical (record per C4-F2) | C3-F5 |
| `GET/POST /transfers`, `POST /transfers/:id/{accept,reject,depart,arrive,cancel}`, `GET /transfers/:id/summary` | nurse, physician | C3-F2, C3-F4 |
| `POST /patients/:id/emergency-access` | nurse, physician | C4-F4 |
| `GET/POST /me/consents`, `GET /me/access-log`, `GET /me/export` | patient | C4-F3, C4-F5, C4-F6 |
| `GET /audit`, `GET /audit/verify`, `GET /audit/report` | DPO | C4-F5 |
| `POST /simulator/scenario` | clinical, engineer (demo only) | – |

## Alarm sequence (C2-F5)

```mermaid
sequenceDiagram
  participant D as Device (simulated)
  participant API as POST /api/device-data
  participant M as MonitoringService
  participant DB as DataAccess
  participant N as NotificationService
  actor Nurse
  actor Ph as On-call physician
  D->>API: reading SpO2 85 (x-device-key)
  API->>M: ingest(message)
  M->>DB: store Observation (pairing → patient)
  M->>M: violation since ≥ delay (30 s)?
  M->>DB: insert Alarm (open, level 0)
  M->>N: notify department nurses
  Nurse->>API: GET /wards/:id/dashboard (every 2 s)
  alt acknowledged
    Nurse->>API: POST /alarms/:id/acknowledge
  else 120 s without acknowledgement
    Note over M: escalate() runs every 5 s
    M->>N: notify responsible physician (level 1)
    N-->>Ph: in-app notification
  end
```

## Design decisions

| ID | Decision | Reason | Requirement |
| --- | --- | --- | --- |
| D1 | Node.js, TypeScript, Express, express-session | Technology recommended in A2 and lecture L9 | – |
| D2 | Modular monolith: one service class per A1 component | Small team and time frame; keeps A1 component boundaries for a later split | Architecture |
| D3 | `DataAccess` interface with an in-memory implementation | Runs without database installation; PostgreSQL (`pg`) implementation can be added behind the same interface (L9/W10 `DataAccess` pattern) | NF-R1 (deferred) |
| D4 | Server-side sessions with 10 min rolling expiry, HttpOnly + SameSite=Strict cookies | Simple and secure for a browser client; no tokens in JavaScript | C4-F1, NF-S1 |
| D5 | Access decision in one place (`AccessControlService`), called by every record endpoint | Need-to-know rule and break-the-glass must be consistent and auditable | C4-F2, C4-F4 |
| D6 | Audit log as append-only hash chain (SHA-256) | Tamper evidence without extra infrastructure | C4-F5 |
| D7 | Booking check and insert without `await` in between | Node.js runs one handler at a time, so the check-and-insert is atomic: no double booking | C1-F3 |
| D8 | Alarm delay measured on device timestamps; escalation by a periodic job with an injectable clock | Deterministic tests for time rules; buffered values keep their real time | C2-F5, NF-R2 |
| D9 | Client in plain TypeScript with ES modules, no framework | Follows the L9 examples (DOM, fetch, async/await); small bundle; strict CSP possible (`script-src 'self'`) | NF-S3, NF-P2 |
| D10 | Dashboard polling every 2 s instead of WebSockets | Meets the 3 s alarm latency (NF-P1) with less complexity | NF-P1 |
| D11 | Device gateway simulated in-process | Real devices and IEEE 11073 SDC are out of scope (lecture W8: device level out of scope) | C2-F3 |

## Testing approach

- **Unit tests** (`tests/unit`): services with a seeded in-memory store and a test clock.
- **Integration tests** (`tests/integration`): HTTP API with supertest, including NF-P1, NF-P2 and security headers.
- **End-to-end tests** (`tests/e2e`): Playwright in Chromium for scenarios S1, S3, S4, S5.
- **CI**: GitHub Actions runs type checks, all tests and `npm audit` on every push and pull request.
