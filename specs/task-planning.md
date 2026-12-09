# Task Planning

Increments follow the requirement categories of A1 v0.4. Each task names the specification it implements; the AI assistant received the task together with the linked Markdown files as context (specification-driven development). Owners: fill in the team member responsible (A2 asks every member to commit code).

Status: ✅ done · 🔄 in progress · ⏳ open

## Increment 0 – Foundation

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 0.1 | Branch `redesign`; project with shared, server and client TypeScript configs | design.md D1 | | ✅ |
| 0.2 | Domain model and SQLite schema (admission as the case) | design.md "Domain model", D2 | | ✅ |
| 0.3 | Data access layer with transactions; append-only access log table | design.md D6 | | ✅ |
| 0.4 | Services wired by `createServices`, manual clock for tests | design.md "Code structure" | | ✅ |
| 0.5 | Express app, route declarations with roles, sessions, WebSocket push | design.md "API", D3 | | ✅ |
| 0.6 | CI on Node.js 24: type checks, tests, build, Playwright, audit | design.md "Testing" | | ✅ |

## Increment 1 – Monitoring and scoring (C1)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 1.1 | NEWS2 chart, rounding, red score, incomplete and not-applicable scores | C1-F5 | | ✅ |
| 1.2 | Monitor registration with API key shown once; deactivation | C1-F1 | | ✅ |
| 1.3 | Reading endpoint with validation, plausible ranges, rejected-readings log | C1-F3 | | ✅ |
| 1.4 | Admission with monitor assignment; discharge; change monitor | C1-F2 | | ✅ |
| 1.5 | Manual observations with recalculation | C1-F4 | | ✅ |
| 1.6 | Trend API with time buckets; trend chart and vital-sign charts | C1-F6 | | ✅ |
| 1.7 | Monitor simulator through the real API | design.md D5 | | ✅ |

## Increment 2 – Alarms and escalation (C2)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 2.1 | Ward dashboard: tiles sorted by score, colour bands, list view, free beds | C2-F1 | | ✅ |
| 2.2 | Raise alarm, priority, one open alarm per admission, suppression rule | C2-F2 | | ✅ |
| 2.3 | Acknowledge; alarm sound and notifications in the browser | C2-F3 | | ✅ |
| 2.4 | Shift check-in; escalation scheduler; doctor's phone view | C2-F4, design.md D4, D10 | | ✅ |
| 2.5 | Close with required note; alarm history | C2-F5 | | ✅ |

## Increment 3 – Handover and reporting (C3)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 3.1 | Handover summary 30 min before shift end | C3-F1 | | ✅ |
| 3.2 | Remarks of the outgoing nurse | C3-F2 | | ✅ |
| 3.3 | Confirmation by the incoming nurse; overdue list for the head nurse | C3-F3 | | ✅ |
| 3.4 | Weekly ward report with CSV export | C3-F4 | | ✅ |

## Increment 4 – Accounts and access (C4, C5)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 4.1 | Sign-in with lockout, generic message, 15-minute idle lock | C4-F1, design.md D8 | | ✅ |
| 4.2 | Role checks on every route and page; "Access denied" page | C4-F2 | | ✅ |
| 4.3 | User administration | C4-F3 | | ✅ |
| 4.4 | Access log: filter, integrity check, CSV for the data protection officer | C4-F4, C5-NF2 | | ✅ |
| 4.5 | Security headers, CSP, HTTPS enforcement option, bundled fonts | C5-NF1, C5-NF3 | | ✅ |

## Increment 5 – Design D and demo

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 5.1 | Design D ("Product") token system and components in React | `CareFlow design directions.pdf` | | ✅ |
| 5.2 | Shell: sidebar per role, top bar, search (Ctrl K), toasts | – | | ✅ |
| 5.3 | Requirement ID tags on every screen and a Requirements page | traceability.md | | ✅ |
| 5.4 | Story of scenarios S1–S4 and the story clock | design.md D11 | | ✅ |
| 5.5 | Presentation mode: slides, live steps with a frozen story clock, persona frames | design.md D11 | | ✅ |
| 5.6 | Responsive layouts for the doctor's phone and print styles | C2-F4, C3-F1 | | ✅ |

## Increment 6 – Verification

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 6.1 | Unit tests per service (128) | all FRs | | ✅ |
| 6.2 | Integration tests: API, every route × every role, NFR measurements, presentation mode, push channel bound to the session (46) | nfr.md | | ✅ |
| 6.3 | End-to-end tests S1–S4 and presentation mode (7) | system-overview.md | | ✅ |
| 6.4 | Traceability, deviations, feedback on A1 | traceability.md | | ✅ |
| 6.5 | Review of the branch by the team; merge into `main` | – | | ✅ |
| 6.6 | Presentation and live demo | A2 | | ⏳ |

## Presentation script (about 15 minutes)

Start the production build with `npm run present`, open `/present` on the presenting laptop (full screen with **F**) and move with the arrow keys or a remote. The story clock stands still on each step; *Live* hints say what to click. The A2 assignment asks for an introduction, a live demonstration, selected code excerpts and a conclusion including the use of AI.

| Steps | Who talks | What to show | Time |
| --- | --- | --- | --- |
| 1–4 Introduction | Jelmar | Problem and goal, main requirements (live ones in bold), system overview (deployment diagram), NEWS2 | 4–5 min |
| 5 S1 | Jutta | Léa's tablet: *Admit patient* → *Use scenario S1 data* → *Admit and start monitoring*; Paul's NEWS2 1 appears | 1.5 min |
| 6–8 S2 + code | Jelmar | Tablet and phone side by side. 02:41: NEWS2 2 → 6, alarm; code slide showing how `shared/news2.ts` turns Paul's values into 6; 02:51: escalated, on the phone *Open patient* for the trend, back, *Close with note* | 4 min |
| 9–10 S3, S4 | Jutta | Nadia confirms Paul's handover; Thomas filters the access log by Paul, *Check integrity*, *Export CSV* | 3 min |
| 11–12 Conclusion | Jutta & Jelmar | Test results (181 automated tests, NFR measurements); project summary, limits, next steps, use of AI, questions | 1.5–2 min |

Who talks when is a suggestion; swap as you like. Both of you must be able to explain any part, questions can go to anyone. If a question comes up, the app stays usable: **≡** → *Open the app*.
