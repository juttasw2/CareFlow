# System Overview – CareFlow Release 1

Source: A1 requirements specification v0.6 (sections 1 to 3). This file summarises what the A2 prototype builds; the full models are in the A1 document.

## 1. Goal and product vision

**Goal of Release 1:** a web application that lets the nurses and doctors of one hospital ward see which patients are deteriorating, raises an alarm when the early warning score rises, and supports the shift handover.

**Client and problem.** Clinique du Lac is a fictional private hospital in Fribourg. On its cardiology ward 3B, one nurse cares for up to 8 patients and measures vital signs in rounds every few hours. Between rounds a deterioration can go unnoticed, and the alarms of bedside monitors can only be heard or seen in the patient's room. At each change of shift, nurses pass on information verbally or on paper and details get lost. Release 1 is a pilot for this ward only.

**Early warning score.** CareFlow uses the National Early Warning Score 2 (NEWS2) of the Royal College of Physicians (2017), which hospitals may use free of charge with acknowledgement. NEWS2 scores seven parameters from 0 to 3: respiration rate, oxygen saturation, supplemental oxygen, systolic blood pressure, pulse, level of consciousness and temperature. The total defines the clinical risk (low 0–4, medium 5–6, high 7 or more). NEWS2 is not used for patients under 16 or for pregnant women.

**Product vision** (template by Geoffrey Moore):

- **For** nurses and doctors on a hospital ward with continuously monitored patients
- **who** must quickly recognise which patients are deteriorating and act promptly,
- **the** CareFlow system
- **is a** web-based ward monitoring dashboard
- **that** integrates vital signs from bedside monitors, prioritises patients by NEWS2, raises alarms and escalates them to the doctor on duty when no nurse responds.
- **Unlike** bedside monitors that alarm only inside the patient's room, and handovers on paper,
- **our product** gives the whole ward team one live overview sorted by urgency, a handover report per shift and a complete history of every alarm raised and closed.

**Scope of Release 1.** In scope: one cardiology ward as a pilot; accounts and roles for nurses, doctors and administrators; ward dashboard with live vital signs and NEWS2; alarms and escalation; shift handover. Simulated: the bedside monitors (a script sends five vital signs through the real API). Out of scope: other wards, transfers, scheduling, a patient app, interfaces to the EHR, laboratory and billing.

## 2. Users and scenarios

### Personas (A1 section 2.1) and demo accounts

Password for every demo account: `careflow`.

| Persona | Role | Demo account |
| --- | --- | --- |
| Léa Fontaine, 31, registered nurse, mainly nights | Nurse | `lea.fontaine` |
| Dr. Jonas Weber, 29, junior doctor on duty at night | Doctor | `jonas.weber` |
| Andrea Baumann, 48, head nurse of the 24-bed ward | Head nurse | `andrea.baumann` |
| Thomas Brunner, 52, IT administrator, supports the data protection officer | Administrator | `thomas.brunner` |

Additional staff of the story: Nadia Rossier (`nadia.rossier`, early-shift nurse), Marc Jacquier (`marc.jacquier`, late-shift nurse), Dr. Sara Keller (`sara.keller`, day doctor) and Ines Moser (deactivated account, shows that a deactivated user keeps their entries).

### Scenarios (A1 section 2.2)

The four scenarios follow the patient Paul Rochat, 72, through one night on the ward. The presentation mode (`/present`) shows each scenario at its moment in the story, with the app in device frames for each persona.

| Scenario | Story time | What happens | Requirements |
| --- | --- | --- | --- |
| S1 Admission and start of monitoring | 19:28 | Léa admits Paul to bed 7 and assigns monitor MON-07; she records "alert" and "room air". Within seconds his NEWS2 appears on the dashboard. | C1-F2 to C1-F5, C2-F1 |
| S2 Alarm and escalation at night | 02:39 | At 02:40 Paul breathes faster and his SpO₂ falls; NEWS2 rises to 6 and an alarm is raised. Léa is busy, so after 10 minutes Dr. Weber is alerted on his phone. He reviews the 6-hour trend, prescribes oxygen and closes the alarm with a note; Léa records the oxygen and the score is recalculated. | C1-F4 to C1-F6, C2-F1 to C2-F5 |
| S3 Handover in the morning | 06:40 | Léa opens the handover for her patients and adds a remark for Paul. At 07:00 Nadia confirms the takeover of each patient. At the end of the week Andrea reads the ward report. | C3-F1 to C3-F4 |
| S4 Data protection request | next day 14:00 | Paul has gone home and asks who looked at his data. Thomas filters the access log by patient and exports it for the data protection officer. | C4-F1, C4-F2, C4-F4 |

**Legal and privacy.** Vital signs and clinical notes are health data, which the revised Swiss Federal Act on Data Protection (FADP, in force since 1 September 2023) treats as sensitive personal data. Patients may ask which data is processed about them (Article 25 FADP); staff are bound by professional secrecy (Article 321 Swiss Criminal Code). For CareFlow this means: access only for ward staff who need it for their role, an access log for each patient, encrypted connections and data kept on the hospital's own servers.

## 3. System overview

CareFlow Release 1 has four parts: monitoring and scoring (C1), alarms and escalation (C2), handover and reporting (C3), and accounts and access (C4). Non-functional requirements: security and privacy (C5), performance and reliability (C6).

### Information flows (A1 Figure 1)

| Flow | From → to | Implemented as |
| --- | --- | --- |
| Vital signs | Bedside monitor → CareFlow | `POST /api/monitor/readings` with the monitor's API key |
| Admissions, monitor assignments, manual observations | Nurse → CareFlow | `POST /api/admissions`, `PUT /api/admissions/:id/monitor`, `POST /api/admissions/:id/observations` |
| NEWS2 scores, alarms, trends | CareFlow → nurses' dashboard | `GET /api/ward`, `GET /api/admissions/:id/trend`, WebSocket push `/ws` |
| Escalated alarms and closing notes | CareFlow ↔ doctor on duty | `GET /api/alarms?scope=mine`, `POST /api/alarms/:id/close` |
| Handover remarks, confirmations, summary | Nurses ↔ CareFlow | `GET /api/handover`, `PUT …/remark`, `POST …/confirm` |
| Ward report | CareFlow → head nurse | `GET /api/report`, `GET /api/report.csv` |
| Accounts, monitor registrations, access log | Administrator ↔ CareFlow | `/api/users`, `/api/monitors`, `/api/access-log` |

### Use cases (A1 Figure 2)

Human actors: nurse, head nurse (a specialisation of nurse that also sees the ward report), doctor on duty and administrator. System actor: the (simulated) bedside monitor. *Calculate NEWS2* runs whenever new vital signs or observations arrive; *Raise alarm* extends it when the score is 5 or more or one parameter scores 3; *Escalate to doctor* extends *Raise alarm* when nobody acknowledges within 10 minutes. *Sign in* applies to every human actor. All use cases of the diagram are implemented; [traceability.md](traceability.md) maps them to code and tests.

### Domain model (A1 Figure 5, section 4.3)

The **Admission** ties a patient to a bed for the stay and is the "case" that holds all monitoring and handover data (as suggested in the A1 feedback). A **MonitorAssignment** ties a monitor to an admission for a period, so every **VitalSignReading** belongs to the right patient. Readings and **ManualObservations** form the **News2Score**. A score at the threshold causes an **Alarm**, which a user acknowledges and closes. A **Handover** from one nurse to the next has one **HandoverItem** per admission with a remark and a confirmation. Every view of patient data creates an **AccessLogEntry**. The patient's date of birth and pregnancy decide whether NEWS2 applies. The implementation is in `server/src/model.ts` and the schema in `server/src/data/schema.ts`; see [design.md](design.md#domain-model).
