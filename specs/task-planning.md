# Task Planning

Increments follow the requirement categories. Each task names the specification it implements; the AI assistant received the task and the linked Markdown files as context. Owners: fill in the team member responsible (every member must commit code, see A2).

Status: ✅ done · 🔄 in progress · ⏳ open · ⏸ deferred

## Increment 0 – Setup

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 0.1 | Repository, branch rules, README, .gitignore | A2 | | ✅ |
| 0.2 | Node.js + TypeScript project (server and client tsconfig) | design.md D1 | | ✅ |
| 0.3 | Domain model from A1 Figure 3 | design.md "Domain model" | | ✅ |
| 0.4 | DataAccess interface, in-memory store, seed data with personas | design.md D3 | | ✅ |
| 0.5 | GitHub Actions CI (typecheck, unit, integration, e2e, audit) | design.md "Testing" | | ✅ |

## Increment 1 – Security foundation (C4)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 1.1 | Login/logout, sessions with 10 min idle timeout | C4-F1 | | ✅ |
| 1.2 | Role checks and treatment-team rule | C4-F2 | | ✅ |
| 1.3 | Audit service with hash chain, verify, report | C4-F5 | | ✅ |
| 1.4 | Break-the-glass with notification | C4-F4 | | ✅ |
| 1.5 | Consent versions and restricted sections | C4-F3 | | ✅ |
| 1.6 | Patient export and own access log | C4-F6, C4-F5 | | ✅ |
| 1.7 | Second factor (TOTP) | C4-F1 | | ⏸ |

## Increment 2 – Scheduling (C1)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 2.1 | Slot search | C1-F2 | | ✅ |
| 2.2 | Booking with conflict handling and alternatives | C1-F3 | | ✅ |
| 2.3 | Cancel and reschedule with 24 h rule | C1-F4 | | ✅ |
| 2.4 | Operation request and OR proposals / confirmation | C1-F5, C1-F6 | | ✅ |
| 2.5 | Bed overview | C1-F7 | | ✅ |
| 2.6 | Patient registration UI | C1-F1 | | ⏸ |
| 2.7 | Bulk rescheduling for absent physicians, emergency displacement | C1-F4, C1-F6 | | ⏸ |

## Increment 3 – Smart equipment and monitoring (C2)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 3.1 | Device registry and status | C2-F1, C2-F6 | | ✅ |
| 3.2 | Pairing rules | C2-F2 | | ✅ |
| 3.3 | Device-data endpoint with validation | C2-F3 | | ✅ |
| 3.4 | Thresholds (defaults + patient-specific) | C2-F4 | | ✅ |
| 3.5 | Alarm delay, escalation job, acknowledgement | C2-F5 | | ✅ |
| 3.6 | Ward dashboard with trends | C2-F7 | | ✅ |
| 3.7 | Device simulator for demos | design.md D11 | | ✅ |

## Increment 4 – Records and transfers (C3)

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 4.1 | Patient list and record view, notes, orders | C3-F5 | | ✅ |
| 4.2 | Transfer state machine with bed reservation and device unpairing | C3-F2 | | ✅ |
| 4.3 | Transfer summary with mandatory-field check | C3-F4 | | ✅ |
| 4.4 | In-app notifications and reminders | C3-F3 | | ✅ |
| 4.5 | General inter-department work list | C3-F1 | | ⏸ |
| 4.6 | Document exchange with GP / EPR | C3-F6 | | ⏸ |

## Increment 5 – Verification

| # | Task | Spec | Owner | Status |
| --- | --- | --- | --- | --- |
| 5.1 | Unit tests per service | all FRs | | ✅ |
| 5.2 | Integration tests incl. NF-P1, NF-P2, NF-S | nfr.md | | ✅ |
| 5.3 | E2E tests for S1, S3, S4, S5 | system-overview.md | | ✅ |
| 5.4 | Traceability matrix and deviations | traceability.md | | ✅ |
| 5.5 | Usability test with 5 users (SUS) | NF-U1 | | ⏳ |
| 5.6 | Presentation and demo script | A2 | | ⏳ |

## Demo script (presentation, about 6 min)

1. `anna.keller`: book a follow-up (S1), show the access log and consent page.
2. `sarah.rossi`: ward dashboard; choose "SpO₂ drop" for Peter Graf; after about 30 s the alarm appears; acknowledge it (S3).
3. `marco.bianchi`: Operations → "Find OR slot" for the pacemaker implantation → confirm (S2).
4. `nina.huber` → Maria Lopez → request transfer; `sarah.rossi` accepts, `nina.huber` confirms departure, `sarah.rossi` confirms arrival (S4).
5. `lea.fischer` opens Anna Keller → break-the-glass; `thomas.frei` sees it in the report and verifies the hash chain (S5).
