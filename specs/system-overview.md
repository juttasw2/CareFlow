# System Overview – CareFlow

Source: A1 Requirements Specification v0.1 (sections 1–3). This file summarises the parts that the A2 prototype implements; the full models are in the A1 document.

## Project goal

CareFlow is one integrated management system for a mid-sized Swiss hospital. It connects patient administration, scheduling, the electronic health record (EHR) and live data from smart ward equipment, with privacy by design under the revFADP, the EPRA and the GDPR.

Product vision (Moore):

- **For** patients, physicians, nurses, administrative and medical-technical staff
- **who** need a reliable, central way to manage patients, appointments, operations and devices,
- **CareFlow** is an integrated hospital management information system
- **that** connects the EHR, scheduling, patient monitoring, communication between departments and patient transfers.
- **Unlike** fragmented systems that need manual data transfer between platforms,
- **our product** offers one role-based platform with automatic device integration, real-time alerts and privacy by design.

## Users (personas, A1 section 2.1)

| Persona | Role in CareFlow | Demo account |
| --- | --- | --- |
| Anna Keller, 68, heart-failure patient | Patient portal | `anna.keller` |
| Dr. Lukas Meier, cardiologist | Physician, Cardiology | `lukas.meier` |
| Sarah Rossi, nurse | Nurse, Cardiology Ward A | `sarah.rossi` |
| Marco Bianchi, head of scheduling office | Administrative staff | `marco.bianchi` |
| Julia Weber, biomedical engineer | Engineer | `julia.weber` |
| Dr. Thomas Frei, data protection officer | DPO | `thomas.frei` |

Additional demo staff: Dr. Eva Schmid and Nina Huber (Emergency Department), Dr. Paul Roth (Anaesthesia), Lea Fischer (nurse, Psychiatry). Password for all: `careflow`.

## Scenarios (A1 section 2.2) and prototype coverage

| Scenario | Summary | Implemented requirements |
| --- | --- | --- |
| S1 Booking a follow-up consultation | Anna books, reschedules or cancels a slot online; the office books for patients | C1-F2, C1-F3, C1-F4, C3-F3, C4-F1 |
| S2 Planning an operation | Dr. Meier requests an operation; Marco confirms a conflict-free OR slot | C1-F5, C1-F6, C3-F3 |
| S3 Monitoring a patient on the smart ward | Devices stream vital signs; threshold violations raise and escalate alarms | C2-F1 – C2-F7 |
| S4 Transfer from emergency to cardiology | Structured transfer with summary, bed reservation and device unpairing | C3-F2, C3-F4, C1-F7, C2-F2 |
| S5 Privacy and access control | Restricted sections, break-the-glass, audit log, own access log, export | C4-F2 – C4-F6 |

## Main information flows (A1 Figure 1)

| Flow | Between | Implemented as |
| --- | --- | --- |
| F1 | Patient ↔ Scheduling | `/api/slots`, `/api/appointments`, `/api/me/*` |
| F2 | Physician ↔ EHR | `/api/patients/:id`, notes, orders, operation and transfer requests |
| F3 | Nurse ↔ Monitoring | `/api/wards/:id/dashboard`, `/api/alarms`, device pairing |
| F4 | DPO ↔ Security | `/api/audit`, `/api/audit/verify`, `/api/audit/report` |
| F5 | Administrative staff ↔ Scheduling | appointments, OR planning, beds |
| F6 | External systems ↔ EHR | deferred (no external systems in the prototype) |
| F7 | Smart devices → Monitoring | `POST /api/device-data` (device gateway, simulated) |
| F8 | Biomedical engineer ↔ Device management | `/api/devices` |

## Use cases (A1 Figure 2)

The prototype implements 20 of the 23 use cases of the overview diagram. Not implemented: UC17 *Exchange documents* (external systems), UC14 *Send department request* as a general work list (transfer requests only), and the bulk part of UC2 (move all appointments of an absent physician).

## Referenced A1 models

- Figure 1 – Information flow diagram → [design.md](design.md#context)
- Figure 2 – Use case diagram → use cases above
- Figure 3 – Conceptual domain model → implemented in `server/src/model/domain.ts`
- Figure 4 – Sequence diagram C2-F5 → [design.md](design.md#alarm-sequence-c2-f5)
- Figure 5 – System architecture → [design.md](design.md#architecture)
