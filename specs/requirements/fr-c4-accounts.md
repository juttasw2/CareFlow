# C4 – Accounts and Access

<!-- The requirement blocks match shared/requirements.ts, which the app shows on its Requirements page. Change both together. -->

Source: A1 specification v0.4, section 4.

Personal accounts with four roles (nurse, head nurse, doctor, administrator). Every view, change and export of patient data is written to an append-only access log, which answers requests of patients under Article 25 FADP (scenario S4).

## C4-F1 – Sign In

- **Description:** Users sign in with user name and password and receive access according to their role. After 5 failed attempts the account is locked for 15 minutes. A session expires after 15 minutes of inactivity. The error message does not say whether the user name or the password was wrong.
- **Acceptance criteria:** Only a right combination starts a session; the sixth attempt in 15 minutes is refused even with the right password.
- **Scenarios:** S1, S2, S3, S4
- **In the app:** `/login`
- **Verified by:** `tests/unit/auth.test.ts`; `tests/integration/api.test.ts › C4-F1`
- **Status:** implemented
- **Note:** The fifth failed attempt already reports the lock; the sign-in button is then disabled and counts down the 15 minutes (change after the user test, 10-Dec-2026).

## C4-F2 – Role-Based Access

- **Description:** Nurse: dashboard, admissions, observations, trends, alarms and handover. Head nurse: all rights of a nurse plus ward report. Doctor: shift check-in, dashboard, trends and closing alarms. Administrator: user accounts, monitors and access log, but no vital signs and notes.
- **Acceptance criteria:** For each of the 4 roles, every page and API call reserved for other roles returns "access denied" (HTTP 403).
- **Scenarios:** S4
- **In the app:** `/requirements`
- **Verified by:** `tests/integration/rbac.test.ts (every route × every role)`
- **Status:** implemented

## C4-F3 – Manage User Accounts

- **Description:** Administrators create, edit and deactivate user accounts and set their role. A deactivated user cannot sign in anymore, but their entries in alarms, handovers and logs are preserved.
- **Scenarios:** S4
- **In the app:** `/admin/users`
- **Verified by:** `tests/integration/api.test.ts › C4-F3`; `tests/unit/auth.test.ts › C4-F3`
- **Status:** implemented
- **Note:** Change after the user test (10-Dec-2026): every user can change their own password (current password required, at least 8 characters); administrators still set the initial password and reset forgotten ones.

## C4-F4 – Log and View Patient Data Access

- **Description:** Each time a user opens patient data, the system logs who, which patient, what and when. Administrators filter the log by patient and period and download it as CSV for the data protection officer.
- **Scenarios:** S4
- **In the app:** `/admin/access-log`
- **Verified by:** `tests/unit/access-log.test.ts`; `tests/e2e/scenarios.spec.ts › S4`
- **Status:** implemented
