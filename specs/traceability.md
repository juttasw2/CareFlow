# Traceability

Implementation status of the A1 requirements, with the code that implements them and the tests that verify them.
Test run: 29 Nov 2026, Node.js 26, Windows 11 – unit 44/44, integration 15/15, end-to-end 4/4 passed. CI repeats the run on every push.

Status: ✅ implemented · 🟡 partial · ⏸ deferred

## Functional requirements

| ID | Name | Status | Code | Evidence (tests) |
| --- | --- | --- | --- | --- |
| C1-F1 | Register and admit patient | ⏸ | seed data only | – |
| C1-F2 | Search available slots | ✅ | `SchedulingService.searchSlots` | unit: *C1-F2 …* (2) |
| C1-F3 | Book appointment | ✅ | `SchedulingService.book` | unit: *C1-F3 …* (5); integration: *exactly one is confirmed*; e2e: S1 |
| C1-F4 | Reschedule or cancel | 🟡 | `SchedulingService.cancel`, `reschedule` | unit: *C1-F4 …* (4); integration: *reschedule* |
| C1-F5 | Request operation | ✅ | `SchedulingService.requestOperation` | unit: *only physicians …* |
| C1-F6 | Schedule operation | 🟡 | `proposeOrSlots`, `scheduleOperation` | unit: *never assigns a room or surgeon twice* |
| C1-F7 | Manage beds | 🟡 | `SchedulingService.wardBeds`, transfers | unit: *occupancy per ward* |
| C2-F1 | Register smart device | ✅ | `DeviceService.register` | unit: *C2-F1 …* (2) |
| C2-F2 | Pair device with patient | ✅ | `DeviceService.pair/unpair` | unit: *C2-F2 …* (2); unit: transfer unpairs MON-1002 |
| C2-F3 | Capture vital signs | 🟡 | `MonitoringService.ingest`, `POST /device-data` | unit: *200 devices … no message lost*; integration: gateway key |
| C2-F4 | Configure alarm thresholds | ✅ | `MonitoringService.setThreshold` | unit: *C2-F4 …* (2) |
| C2-F5 | Raise and escalate alarm | ✅ | `MonitoringService.evaluate/escalate/acknowledge` | unit: *C2-F5 …* (4); integration: acknowledge; e2e: S3 |
| C2-F6 | Monitor device status | ✅ | `DeviceService.statusList/checkMaintenance` | unit: *calibration states …*, *notifies engineers once* |
| C2-F7 | Ward dashboard | ✅ | `MonitoringService.dashboard`, `views/dashboard.ts` | unit: *dashboard lists occupied beds*; e2e: S3 |
| C3-F1 | Inter-department request | 🟡 | transfer requests only | integration: S4 notification |
| C3-F2 | Transfer patient | ✅ | `TransferService` | unit: *full flow with exactly one responsible team*; integration + e2e: S4 |
| C3-F3 | Notify users | 🟡 | `NotificationService` (in-app) | unit: confirmation, alarm, escalation, emergency notifications |
| C3-F4 | Transfer summary | ✅ | `TransferService.summary` | unit: *complete summary … blocks acceptance*, *under 5 seconds* |
| C3-F5 | View and document EHR | ✅ | `EhrService` | unit: C4-F2 tests; e2e: S5 |
| C3-F6 | Exchange documents | ⏸ | – | – |
| C4-F1 | Authenticate user | 🟡 | `AuthService`, `app.ts` session | integration: *C4-F1 …* (2) |
| C4-F2 | Role-based access control | ✅ | `AccessControlService`, `requireRole` | unit + integration: *C4-F2 …* |
| C4-F3 | Manage consent | ✅ | `PortalService.changeConsent`, `AccessControlService.filterNotes` | unit: *C4-F3 …* (2) |
| C4-F4 | Break-the-glass | ✅ | `AccessControlService.breakTheGlass` | unit: *C4-F4 …* (2); integration + e2e: S5 |
| C4-F5 | Audit log and reports | ✅ | `AuditService`, `views/dpo.ts` | unit: *C4-F5 …* (4); integration + e2e: S5 |
| C4-F6 | Export personal data | ✅ | `PortalService.export` | unit + integration: *C4-F6 …* |

## Non-functional requirements

| ID | Status | Measured result | Evidence |
| --- | --- | --- | --- |
| NF-P1 | ✅ (scaled) | alarm visible via dashboard API after 12 ms with 500 paired devices (limit 3 s); UI refresh every 2 s | integration: *NF-P1 …* |
| NF-P2 | ✅ (scaled) | p95 = 72 ms over 1,000 requests, 50 concurrent clients (limit 2 s) | integration: *NF-P2 …* |
| NF-R1 | ⏸ | – | single instance; `/health` endpoint |
| NF-R2 | ⏸ | – | device timestamps preserved |
| NF-S1 | 🟡 | HttpOnly, SameSite=Strict cookies, Secure configurable; bcrypt | integration: *C4-F1 …* |
| NF-S2 | ⏸ | deployment constraint | – |
| NF-S3 | 🟡 | CSP, X-Frame-Options, nosniff, no stack traces; `npm audit` in CI | integration: *NF-S1/NF-S3 …* |
| NF-U1 | 🟡 | booking in 2 clicks after login (e2e); SUS test open | e2e: S1 |
| NF-U2 | 🟡 | labels, focus styles, live regions, contrast; no full audit | manual review |
| NF-I1 | ⏸ | simplified JSON instead of FHIR/SDC | – |

## Deviations from A1

| A1 | Prototype | Reason |
| --- | --- | --- |
| 2FA / SSO / SwissID (C4-F1) | password + session | Scope; no identity provider available |
| Restricted sections visible to "treating psychiatrist" (S5) | visible to the responsible physician of the open case | No specialty-based team model in the prototype |
| Alarm escalation level 2 "ward lead" | all physicians of the department | No ward-lead role in the prototype |
| E-mail/SMS notifications | in-app only | No mail/SMS gateway |
| HL7 FHIR / IEEE 11073 SDC interfaces | simplified JSON message | Real devices out of scope |
| Clinical DB, time-series store, replication | in-memory `DataAccess` | Runs without installation; interface ready for PostgreSQL |
| 4 languages | English | Scope |
