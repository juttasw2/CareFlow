# Traceability

Implementation status of the A1 v0.6 requirements, the code that implements them and the tests that verify them. The same catalogue is shown in the app under **Project → Requirements**, and every screen carries the IDs of the requirements it implements (switch "Requirement IDs" in the top bar).

Test run: 10 Dec 2026, Node.js 24, Windows 11. Unit 131/131, integration 46/46, end-to-end 7/7 passed. CI repeats the run on every push.

Status: ✅ implemented · 🟡 partly implemented

## Functional requirements

| ID | Name | Status | Code | Tests |
| --- | --- | --- | --- | --- |
| C1-F1 | Register Monitor | ✅ | `MonitorService.register`, `setActive`; page `/admin/monitors` | integration `api.test.ts › C1-F1`; unit `readings.test.ts › deactivated monitor` |
| C1-F2 | Admit Patient and Assign Monitor | ✅ | `AdmissionService.admit`, `discharge`, `changeMonitor`; `AdmitModal` | unit `admissions.test.ts` (9); e2e S1 |
| C1-F3 | Receive Vital Signs | ✅ | `ScoringService.ingest`, `validate`; `POST /api/monitor/readings` | unit `readings.test.ts` (9); integration `nfr.test.ts › C1-F3 24 monitors for 10 minutes` |
| C1-F4 | Enter Manual Observations | ✅ | `ScoringService.recordObservation`; observation dialog on the patient page | unit `alarms.test.ts › oxygen recalculates` |
| C1-F5 | Calculate NEWS2 | ✅ | `shared/news2.ts` (`calculateNews2`), `ScoringService.recalculate`, `recalculateStale` | unit `news2.test.ts` (64: every chart cell and boundary, rounding, red score, stale values, under 16, pregnancy) |
| C1-F6 | View Patient Trend | ✅ | `WardService.trend`; `TrendChart`, `VitalMultiples` | integration `api.test.ts › C1-F6 trend` |
| C2-F1 | Ward Dashboard | ✅ | `WardService.dashboard`; page `/ward` (tiles and list) | integration `api.test.ts › C2-F1 dashboard`; e2e S1 |
| C2-F2 | Raise Alarm | ✅ | `AlarmService.onScore` | unit `alarms.test.ts › C2-F2` |
| C2-F3 | Acknowledge Alarm | ✅ | `AlarmService.acknowledge` | unit `alarms.test.ts › C2-F3`; integration `api.test.ts › C2-F3` |
| C2-F4 | Escalate to Doctor | ✅ | `AlarmService.escalateDue`, `routeUnassigned`; scheduler in `server.ts`; page `/escalations` | unit `alarms.test.ts › C2-F4`; e2e S2 |
| C2-F5 | Close Alarm with Note | ✅ | `AlarmService.close`; `CloseAlarmModal` | unit `alarms.test.ts › C2-F5`; integration `api.test.ts › C2-F5`; e2e S2 |
| C3-F1 | Generate Handover Summary | ✅ | `HandoverService.generateDue`, `get` | unit `handover.test.ts › C3-F1` (8 patients, 5 alarms; 06:29 vs 06:30) |
| C3-F2 | Add Handover Remark | ✅ | `HandoverService.remark` | unit `handover.test.ts › C3-F2`; e2e S3 |
| C3-F3 | Confirm Handover | ✅ | `HandoverService.confirm`, `flagOverdue`, `overdue` | unit `handover.test.ts › C3-F3`; e2e S3 |
| C3-F4 | Ward Report | ✅ | `ReportService.week`, `csv`; page `/report` | unit `report.test.ts` (6); integration `api.test.ts › C3-F4` |
| C4-F1 | Sign In | ✅ | `AuthService.signIn`; `http/session.ts` (idle timeout); `IdleGuard` | unit `auth.test.ts` (6); integration `api.test.ts › C4-F1` (lockout, idle timeout, refreshes), `push.test.ts › C4-F1` (sign-out and idle timeout close the push channel; other origins refused) |
| C4-F2 | Role-Based Access | ✅ | route declarations in `http/routes.ts`; `shared/access.ts` for pages | integration `rbac.test.ts` (every route × every role, every page × every role); e2e |
| C4-F3 | Manage User Accounts | ✅ | `AuthService.create`, `update`; page `/admin/users` | unit `auth.test.ts › C4-F3`; integration `api.test.ts › C4-F3`, `push.test.ts › C4-F3` (deactivation closes the push channel) |
| C4-F4 | Log and View Patient Data Access | ✅ | `AccessLogService`; page `/admin/access-log` | unit `access-log.test.ts` (5); integration `api.test.ts › C4-F4`; e2e S4 |

## Non-functional requirements

All measured by `tests/integration/nfr.test.ts`; values from the test run above (in-process server, Windows laptop).

| ID | Name | Status | Measured | How |
| --- | --- | --- | --- | --- |
| C5-NF1 | Protected Passwords and Connections | 🟡 | 100% bcrypt hashes with cost 10; plain HTTP redirected (308) or refused (403) when `REQUIRE_HTTPS=true`; 0 passwords, API keys or vital sign values in the server log | Checks every stored hash, calls the app with and without `X-Forwarded-Proto: https`, captures the console during sign-ins, readings and errors |
| C5-NF2 | Complete Access Logging | ✅ | 100 of 100 actions by four roles logged (25 per role); 0 routes that change the log; UPDATE/DELETE rejected by the database; hash chain valid | Scripted actions over HTTP; route list; triggers tested in `access-log.test.ts` |
| C5-NF3 | Data Minimisation and Local Hosting | ✅ | Patient table has exactly the 6 domain fields; 0 outgoing connections other than localhost; CSP allows only the own server | Spy on `net.Socket.connect` during a scripted run; schema check; response headers |
| C6-NF1 | Alarm Latency | ✅ | 50 violations from 24 monitors: median 11 ms, p95 18 ms, max 22 ms (limit 10 s / 20 s) | Real HTTP server and WebSocket; time from sending the reading to the `alarm` push message |
| C6-NF2 | Response Time under Load | ✅ | 24 beds, 24 h of 5-second data (2.07 million readings), monitors sending: dashboard median 10 ms (max 75), 24-hour trend median 158 ms (max 249), handover median 12 ms (max 19); 20/20 within 2 s; 0 readings rejected | Real HTTP server, 20 requests each while all 24 monitors send |
| C6-NF3 | Availability and No Data Loss | ✅ | After a restart, 100% of readings, alarms, handover items and log entries present; server answers after 0.2 s | File database closed and reopened by a new server instance |

The load test found a slow query: the dashboard needed 1.2 s with 2 million readings because "last reading received" scanned the whole table. It now uses the monitor index (`store.readings.lastReceived`), which brought it down to 10 ms.

## Deviations and clarifications

| Requirement | A1 says | Prototype | Reason |
| --- | --- | --- | --- |
| Architecture (A1 section 5) | PostgreSQL database | SQLite file through `node:sqlite` (design decision D2) | No database server to install; same guarantees for one ward (transactions, triggers, persistence). Switching later only touches the data layer. |
| C5-NF1 | All connections encrypted | HTTPS is terminated by the hospital's reverse proxy; the app enforces it (`REQUIRE_HTTPS`, secure cookies, HSTS) but the prototype ships without a proxy | TLS certificates belong to the hospital's infrastructure |
| C2-F1 | Dashboard updates every 5 seconds | Pushed at once over WebSocket; 30 s refresh as fallback, 5 s while the push channel is down | Faster than 5 s polling and less load (D3) |
| C2-F1 | All beds as tiles | Occupied beds as tiles, free beds as a compact row of chips below (a nurse admits from there) | 16 empty tiles would push patients off the screen |
| C2-F2 | One open alarm per admission | Clarified: after closing above the threshold, a new alarm needs a higher risk level or a score that first fell below 5 | Otherwise every 5-second reading would raise a new alarm right after closing |
| C4-F4, C5-NF2 | Every view is logged | Every opened page or patient is logged; automatic refreshes of an open page are not (D7) | One entry per refresh would flood the log and hide real accesses |
| C3-F1 | Summary with scores, trend, alarms, observation changes | Also lists the clinical notes of the shift (nurses and doctors can add notes on the patient page) | Scenario S3 asks for "the notes entered by the nurses and doctors" |
| C2-F4, C3-F3 | Doctor on duty; outgoing and incoming nurse | Staff check in for their shift (or the next one, from 60 min before) | Needed to know who receives escalations and who may add remarks or confirm |
| Domain model | Patient attributes | Patient number, names, date of birth, pregnancy; no further fields | C5-NF3 data minimisation |
| Demo story | Bernasconi's alarm acknowledged at 02:44 | Acknowledged at 02:38 | So that only Paul's alarm escalates in S2, as the scenario describes |
| Demo story, S1 | Léa, a night nurse, admits Paul at 19:30, during the late shift (15:00 to 23:00) | Léa checks in for the late shift at 19:00 and stays for the night | The A1 scenario and persona disagreed; A1 v0.5 now says Léa covers the late shift and stays on for her night shift |

## Feedback on A1 and how it was addressed

| Feedback (Felix Härer) | Change |
| --- | --- |
| Revise "goal or product vision", since the document covers both | Section 1 is now "Project Goal and Product Vision" in A1 v0.6 and "Goal and product vision" in [system-overview.md](system-overview.md); it starts with the goal of Release 1, then the product vision |
| Class diagram could come after the requirements; a PatientRecord/Case class could tie the records together | The Admission is that case: every reading, score, alarm, note and handover item belongs to an admission ([design.md](design.md#domain-model)). In A1 v0.5 the class diagram moved to Section 4.3, after the requirements, and the Admission bullet says it is the case of a stay |
| Reference the use cases for the access log | C4-F4 is linked to scenario S4 and the use case *View access log*; the page shows its requirement IDs. A1 v0.5 adds "Use case: View access log (Figure 2)" to C4-F4 |
| Deployment diagram: show the web server and components nested in the Node app; improve the relationship to the database | [design.md](design.md#deployment-diagram-a1-figure-6-revised): web server and services nested inside the CareFlow application inside Node.js; only the data access layer talks to the database. A1 v0.5 has this as the new Figure 6 ([PNG](../docs/figure-6-deployment-diagram-v0.5.png), drawn in draw.io) and SQLite instead of PostgreSQL in Section 5 |
