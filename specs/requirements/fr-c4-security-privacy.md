# C4 – Security, Privacy and Consent

Health data is sensitive personal data (revFADP Art. 5, GDPR Art. 9). CareFlow enforces need-to-know access, consent and full traceability.

## C4-F1 – Authenticate user
- **Description:** Users log in with user name and password; sessions end after 10 min of inactivity.
- **Rules:** Passwords stored as bcrypt hashes; session ID regenerated at login; cookie HttpOnly, SameSite=Strict, Secure in production; the same error for unknown user and wrong password.
- **Deviation:** Second factor (2FA, SwissID, badge + PIN) and hospital SSO are deferred.

## C4-F2 – Role-based access control
- **Description:** Access depends on role (patient, physician, nurse, admin, engineer, DPO) and on membership of the patient's treatment team.
- **Rules:**
  - Patients read only their own data.
  - Physicians and nurses read records of patients with an open case in one of their departments, of accepted incoming transfers, or after break-the-glass.
  - Admin, engineer and DPO cannot open clinical records.
- **Acceptance criteria:** Each role receives 403 for functions outside its role (integration tests).

## C4-F3 – Manage patient consent
- **Description:** Patients grant, restrict and revoke consent for sharing (GP, EPR, research) and restrict record sections.
- **Rules:** Restrictions apply immediately; restricted sections are visible only to the patient and the responsible physician, also after break-the-glass. Every change creates a new version; the previous version gets an end date.
- **Acceptance criteria:** After revoking a restriction, the section is visible on the next read; the history shows each version with date.

## C4-F4 – Emergency access (break-the-glass)
- **Description:** Clinical staff outside the treatment team can open a record after giving a justification.
- **Rules:** Justification of at least 10 characters; access valid for 24 h; DPO and responsible physician are notified; restricted sections stay hidden.
- **Acceptance criteria:** 100 % of break-the-glass accesses appear in the DPO report with user, time, patient and reason.

## C4-F5 – Audit log and compliance reports
- **Description:** Every read and write of patient data, logins, consent changes and exports are logged; the DPO filters the log, verifies its integrity and sees a weekly report of unusual access.
- **Rules:** Append-only store; each entry contains the SHA-256 hash of its predecessor (hash chain); the report lists break-the-glass and bulk access (> 50 patients per user and hour). Patients see who accessed their record.
- **Acceptance criteria:** No role can change or delete entries; verification detects any changed or removed entry.

## C4-F6 – Export personal data
- **Description:** On request, the patient downloads a machine-readable JSON export of all data stored about them; the export is audited.
