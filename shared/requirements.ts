/**
 * Requirement catalogue of CareFlow Release 1 (A1 specification v0.4, section 4).
 * The client shows these as requirement ID tags on the screen and on the Requirements page,
 * so every element of the UI can be traced back to the specification.
 */

export type RequirementCategory = "C1" | "C2" | "C3" | "C4" | "C5" | "C6";

export interface Requirement {
  id: string;
  name: string;
  category: RequirementCategory;
  kind: "functional" | "non-functional";
  description: string;
  acceptance?: string;
  scenarios: string[];
  /** Where to see it in the app (client route). */
  where?: string;
  /** Automated tests that verify it. */
  tests: string[];
  status: "implemented" | "partial";
  /** Deviation from A1 or clarification, documented in specs/traceability.md. */
  note?: string;
}

export const CATEGORY_NAME: Record<RequirementCategory, string> = {
  C1: "Monitoring and Scoring",
  C2: "Alarms and Escalation",
  C3: "Handover and Reporting",
  C4: "Accounts and Access",
  C5: "Security and Privacy",
  C6: "Performance and Reliability",
};

export const REQUIREMENTS: Requirement[] = [
  {
    id: "C1-F1", name: "Register Monitor", category: "C1", kind: "functional",
    description: "Administrators register a monitor with serial number and type. The system creates an API key, which the monitor provides with every reading. A monitor can be deactivated in case it is repaired or decommissioned.",
    scenarios: ["S1"], where: "/admin/monitors", status: "implemented",
    tests: ["tests/integration/api.test.ts › C1-F1", "tests/unit/readings.test.ts › deactivated monitor"],
  },
  {
    id: "C1-F2", name: "Admit Patient and Assign Monitor", category: "C1", kind: "functional",
    description: "A nurse admits a patient to an unoccupied bed of the ward with patient number, name, date of birth and pregnancy status, and assigns a free monitor to the admission. A monitor is associated with at most one admission at any moment; an assignment terminates with discharge or removal of the monitor.",
    scenarios: ["S1"], where: "/ward", status: "implemented",
    tests: ["tests/unit/admissions.test.ts", "tests/e2e/scenarios.spec.ts › S1"],
  },
  {
    id: "C1-F3", name: "Receive Vital Signs", category: "C1", kind: "functional",
    description: "The system receives vital sign readings from monitors and keeps them associated with the admission assigned to the monitor. Invalid API key or deactivated monitor: rejected and logged. No assignment: rejected. Improbable values are rejected.",
    acceptance: "When 24 simulated monitors send data for 10 minutes, all correct readings are stored and all invalid readings are rejected with an error message.",
    scenarios: ["S1", "S2"], where: "/admin/monitors", status: "implemented",
    tests: ["tests/unit/readings.test.ts", "tests/integration/nfr.test.ts › C1-F3 24 monitors for 10 minutes"],
  },
  {
    id: "C1-F4", name: "Enter Manual Observations", category: "C1", kind: "functional",
    description: "A nurse records the level of consciousness (alert, new confusion, voice, pain or unresponsive) and whether the patient takes supplemental oxygen. The values remain valid until changed again by a nurse; every change triggers calculation of the NEWS2 score.",
    scenarios: ["S1", "S2"], where: "/ward", status: "implemented",
    tests: ["tests/unit/alarms.test.ts › oxygen recalculates", "tests/e2e/scenarios.spec.ts › S2"],
  },
  {
    id: "C1-F5", name: "Calculate NEWS2", category: "C1", kind: "functional",
    description: "Every parameter gets 0 to 3 points from the NEWS2 chart (SpO₂ scale 1), total 0 to 20. Risk: low 0 to 4, medium 5 or 6, high 7 or more. A parameter with 3 points is a red score. A value missing in the last 15 minutes gives an incomplete score. No score under 16 years or during pregnancy. Recalculated with each new reading or observation.",
    acceptance: "From 30 test cases derived from the NEWS2 scoring chart, including all boundary values, the calculated total and risk level match the expected result in 30 out of 30 cases.",
    scenarios: ["S1", "S2"], where: "/ward", status: "implemented",
    tests: ["tests/unit/news2.test.ts (64: every chart cell and boundary)"],
  },
  {
    id: "C1-F6", name: "View Patient Trend", category: "C1", kind: "functional",
    description: "Nurses and doctors can view a chart showing each vital sign and the NEWS2 score over the last 24 hours, with alarms noted on the time axis.",
    scenarios: ["S2"], where: "/ward", status: "implemented",
    tests: ["tests/integration/api.test.ts › C1-F6 trend"],
  },
  {
    id: "C2-F1", name: "Ward Dashboard", category: "C2", kind: "functional",
    description: "Nurses and doctors view all beds of the ward as tiles, with name of the patient, last recorded vital signs, NEWS2 score and alarm state, sorted by score with the highest first. Colours: green for low risk, yellow for a red score in one parameter, orange for medium and red for high risk. The dashboard updates every 5 seconds.",
    scenarios: ["S1", "S2"], where: "/ward", status: "implemented",
    tests: ["tests/integration/api.test.ts › C2-F1 dashboard", "tests/e2e/scenarios.spec.ts › S1"],
    note: "Updates are pushed over WebSocket as soon as a score changes; as a fallback the page refreshes every 30 seconds, and every 5 seconds while the push channel is down.",
  },
  {
    id: "C2-F2", name: "Raise Alarm", category: "C2", kind: "functional",
    description: "Threshold: a total of 5 or more, or a red score in one parameter. Priority high for 7 or more, otherwise medium. While an alarm is open no other alarm is raised for the admission; if the risk rises from medium to high, the priority is raised. An incomplete score raises no alarm but shows \"values missing\". A raised alarm is shown with sound on the dashboard and tablets.",
    acceptance: "During a simulator run with 20 planned deteriorations above the threshold, exactly 20 alarms are raised, and none while the score stays below the threshold.",
    scenarios: ["S2"], where: "/alarms", status: "implemented",
    tests: ["tests/unit/alarms.test.ts › C2-F2"],
    note: "Clarification: after an alarm is closed while the score is still above the threshold, a new alarm is raised only when the risk rises further or after the score first fell below the threshold. Otherwise every 5-second reading would raise a new alarm. Change after the user test (10-Dec-2026): an open alarm that falls below the threshold and rises again alerts the nurses again (message and tone), and the tone repeats every 30 seconds until the alarm is acknowledged.",
  },
  {
    id: "C2-F3", name: "Acknowledge Alarm", category: "C2", kind: "functional",
    description: "A nurse acknowledges a raised alarm. The system stores who acknowledged it and when, and stops the escalation timer. The alarm remains open until it is closed.",
    scenarios: ["S2"], where: "/alarms", status: "implemented",
    tests: ["tests/unit/alarms.test.ts › C2-F3"],
  },
  {
    id: "C2-F4", name: "Escalate to Doctor", category: "C2", kind: "functional",
    description: "A medium-priority alarm not acknowledged within 10 minutes is escalated to the doctor who checked in for the ward in the current shift. A high-priority alarm is escalated immediately, besides alerting the nurses. The escalation contains patient, bed, score and a link to the trend.",
    acceptance: "In 20 of 20 unacknowledged medium test alarms the doctor receives the escalation between 10:00 and 10:30 minutes after raising. Acknowledged alarms are not escalated.",
    scenarios: ["S2"], where: "/escalations", status: "implemented",
    tests: ["tests/unit/alarms.test.ts › C2-F4"],
  },
  {
    id: "C2-F5", name: "Close Alarm with Note", category: "C2", kind: "functional",
    description: "A nurse or a doctor closes an acknowledged or escalated alarm with a mandatory note about the actions taken. Closed alarms remain in the history of the patient and in the handover summary.",
    scenarios: ["S2"], where: "/alarms", status: "implemented",
    tests: ["tests/unit/alarms.test.ts › C2-F5", "tests/e2e/scenarios.spec.ts › S2"],
    note: "Change after the user test (10-Dec-2026): an alarm that nobody has acknowledged yet is closed by CareFlow itself when the score falls below the threshold, with an automatic note; a new deterioration then raises a new alarm. Acknowledged and escalated alarms are still closed by a person with a note.",
  },
  {
    id: "C3-F1", name: "Generate Handover Summary", category: "C3", kind: "functional",
    description: "Shifts: early 07:00 to 15:00, late 15:00 to 23:00, night 23:00 to 07:00. The summary is available 30 minutes before the end of the shift and may be filtered by bed. Per patient: current score and risk, highest score of the shift, trend, all alarms of the shift with outcome and closing note, and changed manual observations. Listed by current score, highest first.",
    acceptance: "For a test night with 8 patients and 5 alarms the summary includes all 8 patients and all 5 alarms with their outcome.",
    scenarios: ["S3"], where: "/handover", status: "implemented",
    tests: ["tests/unit/handover.test.ts › C3-F1"],
  },
  {
    id: "C3-F2", name: "Add Handover Remark", category: "C3", kind: "functional",
    description: "The outgoing nurse adds a remark of at most 500 characters to a patient's handover item, e.g. a pending task or a planned review.",
    scenarios: ["S3"], where: "/handover", status: "implemented",
    tests: ["tests/unit/handover.test.ts › C3-F2"],
  },
  {
    id: "C3-F3", name: "Confirm Handover", category: "C3", kind: "functional",
    description: "The incoming nurse confirms each handover item; the system stores who handed over which patient to whom and when. Only a nurse signed in for the next shift can confirm. Items not confirmed 30 minutes after the start of the shift appear on the head nurse's list.",
    acceptance: "After a test handover of 8 patients, 8 confirmations with both nurses and a time are stored, and an unconfirmed item appears on the head nurse's list 30 minutes after the start of the shift.",
    scenarios: ["S3"], where: "/handover", status: "implemented",
    tests: ["tests/unit/handover.test.ts › C3-F3", "tests/e2e/scenarios.spec.ts › S3"],
  },
  {
    id: "C3-F4", name: "Ward Report", category: "C3", kind: "functional",
    description: "The head nurse receives a report for the selected week: number of alarms by priority, median and maximum time until acknowledgement, number of escalations, and share of handover items confirmed in time. Downloadable as CSV.",
    scenarios: ["S3"], where: "/report", status: "implemented",
    tests: ["tests/unit/report.test.ts", "tests/integration/api.test.ts › C3-F4 CSV"],
  },
  {
    id: "C4-F1", name: "Sign In", category: "C4", kind: "functional",
    description: "Users sign in with user name and password and receive access according to their role. After 5 failed attempts the account is locked for 15 minutes. A session expires after 15 minutes of inactivity. The error message does not say whether the user name or the password was wrong.",
    acceptance: "Only a right combination starts a session; the sixth attempt in 15 minutes is refused even with the right password.",
    scenarios: ["S1", "S2", "S3", "S4"], where: "/login", status: "implemented",
    tests: ["tests/unit/auth.test.ts", "tests/integration/api.test.ts › C4-F1", "tests/integration/push.test.ts › C4-F1"],
    note: "The fifth failed attempt already reports the lock; the sign-in button is then disabled and counts down the 15 minutes (change after the user test, 10-Dec-2026).",
  },
  {
    id: "C4-F2", name: "Role-Based Access", category: "C4", kind: "functional",
    description: "Nurse: dashboard, admissions, observations, trends, alarms and handover. Head nurse: all rights of a nurse plus ward report. Doctor: shift check-in, dashboard, trends and closing alarms. Administrator: user accounts, monitors and access log, but no vital signs and notes.",
    acceptance: "For each of the 4 roles, every page and API call reserved for other roles returns \"access denied\" (HTTP 403).",
    scenarios: ["S4"], where: "/requirements", status: "implemented",
    tests: ["tests/integration/rbac.test.ts (every route × every role)"],
  },
  {
    id: "C4-F3", name: "Manage User Accounts", category: "C4", kind: "functional",
    description: "Administrators create, edit and deactivate user accounts and set their role. A deactivated user cannot sign in anymore, but their entries in alarms, handovers and logs are preserved.",
    scenarios: ["S4"], where: "/admin/users", status: "implemented",
    tests: ["tests/integration/api.test.ts › C4-F3", "tests/integration/push.test.ts › C4-F3"],
    note: "Change after the user test (10-Dec-2026): every user can change their own password (current password required, at least 8 characters); administrators still set the initial password and reset forgotten ones.",
  },
  {
    id: "C4-F4", name: "Log and View Patient Data Access", category: "C4", kind: "functional",
    description: "Each time a user opens patient data, the system logs who, which patient, what and when. Administrators filter the log by patient and period and download it as CSV for the data protection officer.",
    scenarios: ["S4"], where: "/admin/access-log", status: "implemented",
    tests: ["tests/unit/access-log.test.ts", "tests/e2e/scenarios.spec.ts › S4"],
  },
  {
    id: "C5-NF1", name: "Protected Passwords and Connections", category: "C5", kind: "non-functional",
    description: "Passwords are stored only as salted hashes, and all connections between browsers, monitors and the server are encrypted.",
    acceptance: "100% of stored passwords are bcrypt hashes with cost factor ≥ 10. 100% of plain HTTP requests are refused or redirected to HTTPS. 0 passwords and 0 vital sign values in plain text in the server logs.",
    scenarios: [], status: "partial",
    tests: ["tests/integration/nfr.test.ts › C5-NF1"],
    note: "Bcrypt and the HTTPS redirect are implemented; TLS itself is terminated by the hospital's reverse proxy, which the prototype does not include.",
  },
  {
    id: "C5-NF2", name: "Complete Access Logging", category: "C5", kind: "non-functional",
    description: "Every view or change of patient data is logged, and log entries cannot be changed or deleted through the application.",
    acceptance: "In a scripted test with 100 views and changes by all four roles, 100 of 100 actions appear in the access log. 0 API endpoints allow editing or deleting a log entry.",
    scenarios: ["S4"], status: "implemented",
    tests: ["tests/integration/nfr.test.ts › C5-NF2", "tests/unit/access-log.test.ts › append-only"],
  },
  {
    id: "C5-NF3", name: "Data Minimisation and Local Hosting", category: "C5", kind: "non-functional",
    description: "CareFlow keeps only the patient data needed for monitoring and handover: no diagnoses, insurance or contact data. All data is stored on the hospital's own servers.",
    acceptance: "The patient table contains no fields other than those in the domain model. In a one-hour run there are 0 calls to external services.",
    scenarios: [], status: "implemented",
    tests: ["tests/integration/nfr.test.ts › C5-NF3"],
    note: "Fonts are bundled with the app instead of loaded from a font service, so the browser makes no external calls either.",
  },
  {
    id: "C6-NF1", name: "Alarm Latency", category: "C6", kind: "non-functional",
    description: "Time between a reading that violates the alarm threshold arriving at the server and the alarm appearing on the dashboard.",
    acceptance: "With 24 simulated monitors and 50 threshold violations, at least 95% of alarms appear within 10 seconds and none takes more than 20 seconds.",
    scenarios: ["S2"], status: "implemented",
    tests: ["tests/integration/nfr.test.ts › C6-NF1"],
  },
  {
    id: "C6-NF2", name: "Response Time under Load", category: "C6", kind: "non-functional",
    description: "Pages stay responsive on a ward tablet while all monitors of the ward are sending.",
    acceptance: "With 24 monitors sending 5 parameters every 5 seconds, the dashboard, trend and handover load within 2 seconds in 19 of 20 tests with 24 occupied beds and 24 hours of data. 0 readings rejected due to load.",
    scenarios: [], status: "implemented",
    tests: ["tests/integration/nfr.test.ts › C6-NF2"],
  },
  {
    id: "C6-NF3", name: "Availability and No Data Loss", category: "C6", kind: "non-functional",
    description: "CareFlow is available continuously during the pilot and loses no stored data when the server restarts.",
    acceptance: "After a restart, 100% of readings, alarms and handover items stored before are available, and the server answers within 60 seconds.",
    scenarios: [], status: "implemented",
    tests: ["tests/integration/nfr.test.ts › C6-NF3"],
    note: "Data is kept in an SQLite file instead of PostgreSQL (see design decision D2); the 99.5% monthly availability can only be measured in the pilot.",
  },
];

export const REQUIREMENT_BY_ID: Record<string, Requirement> = Object.fromEntries(REQUIREMENTS.map((r) => [r.id, r]));
