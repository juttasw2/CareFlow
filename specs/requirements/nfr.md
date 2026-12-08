# Non-functional requirements – C5 Security and Privacy, C6 Performance and Reliability

<!-- The requirement blocks match shared/requirements.ts, which the app shows on its Requirements page. Change both together. -->

Source: A1 specification v0.4, section 4. Every acceptance criterion is measured by an automated test in `tests/integration/nfr.test.ts`; the test prints the measured values (alarm latency, response times).

Legal basis: vital signs and clinical notes are health data, which the revised FADP (in force since 1 September 2023) treats as sensitive personal data. Patients may ask which data is processed about them (Article 25 FADP); staff are bound by professional secrecy (Article 321 Swiss Criminal Code).

## C5-NF1 – Protected Passwords and Connections

- **Description:** Passwords are stored only as salted hashes, and all connections between browsers, monitors and the server are encrypted.
- **Acceptance criteria:** 100% of stored passwords are bcrypt hashes with cost factor ≥ 10. 100% of plain HTTP requests are refused or redirected to HTTPS. 0 passwords and 0 vital sign values in plain text in the server logs.
- **Verified by:** `tests/integration/nfr.test.ts › C5-NF1`
- **Status:** partly implemented
- **Note:** Bcrypt and the HTTPS redirect are implemented; TLS itself is terminated by the hospital's reverse proxy, which the prototype does not include.

## C5-NF2 – Complete Access Logging

- **Description:** Every view or change of patient data is logged, and log entries cannot be changed or deleted through the application.
- **Acceptance criteria:** In a scripted test with 100 views and changes by all four roles, 100 of 100 actions appear in the access log. 0 API endpoints allow editing or deleting a log entry.
- **Scenarios:** S4
- **Verified by:** `tests/integration/nfr.test.ts › C5-NF2`; `tests/unit/access-log.test.ts › append-only`
- **Status:** implemented

## C5-NF3 – Data Minimisation and Local Hosting

- **Description:** CareFlow keeps only the patient data needed for monitoring and handover: no diagnoses, insurance or contact data. All data is stored on the hospital's own servers.
- **Acceptance criteria:** The patient table contains no fields other than those in the domain model. In a one-hour run there are 0 calls to external services.
- **Verified by:** `tests/integration/nfr.test.ts › C5-NF3`
- **Status:** implemented
- **Note:** Fonts are bundled with the app instead of loaded from a font service, so the browser makes no external calls either.

## C6-NF1 – Alarm Latency

- **Description:** Time between a reading that violates the alarm threshold arriving at the server and the alarm appearing on the dashboard.
- **Acceptance criteria:** With 24 simulated monitors and 50 threshold violations, at least 95% of alarms appear within 10 seconds and none takes more than 20 seconds.
- **Scenarios:** S2
- **Verified by:** `tests/integration/nfr.test.ts › C6-NF1`
- **Status:** implemented

## C6-NF2 – Response Time under Load

- **Description:** Pages stay responsive on a ward tablet while all monitors of the ward are sending.
- **Acceptance criteria:** With 24 monitors sending 5 parameters every 5 seconds, the dashboard, trend and handover load within 2 seconds in 19 of 20 tests with 24 occupied beds and 24 hours of data. 0 readings rejected due to load.
- **Verified by:** `tests/integration/nfr.test.ts › C6-NF2`
- **Status:** implemented

## C6-NF3 – Availability and No Data Loss

- **Description:** CareFlow is available continuously during the pilot and loses no stored data when the server restarts.
- **Acceptance criteria:** After a restart, 100% of readings, alarms and handover items stored before are available, and the server answers within 60 seconds.
- **Verified by:** `tests/integration/nfr.test.ts › C6-NF3`
- **Status:** implemented
- **Note:** Data is kept in an SQLite file instead of PostgreSQL (see design decision D2); the 99.5% monthly availability can only be measured in the pilot.
