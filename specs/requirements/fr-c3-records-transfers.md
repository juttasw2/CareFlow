# C3 – Clinical Records, Communication and Transfers

Staff document care in the EHR, communicate between departments and transfer patients without loss of information.

## C3-F1 – Send inter-department request
- **Description:** Staff send structured requests to another department; the receiver sees them in a work list with a status.
- **Prototype:** Implemented for transfer requests only (C3-F2). Consultation and lab/radiology orders as cross-department work lists are deferred; orders are documented in the record.

## C3-F2 – Transfer patient between departments
- **Description:** A patient is moved from one department to another with a defined hand-over of responsibility.
- **Inputs:** patientId, target department, reason, urgency.
- **Preconditions:** Open inpatient case; the requester belongs to the treating team.
- **Steps:**
  1. Source team requests the transfer; the target department is notified.
  2. Target team reviews the summary and accepts with a free bed (bed becomes *reserved*) or rejects with a reason.
  3. Source team confirms departure; all paired devices are unpaired.
  4. Target team confirms arrival; case department, bed and responsible physician change; the old bed becomes free.
- **Rules:** Status sequence *requested → accepted → in-transit → completed* (or *rejected / cancelled*); other transitions are rejected. Until arrival is confirmed, the source team stays responsible; after acceptance the target team may read the record (basis *transfer-target*).
- **Acceptance criteria:** In every completed test transfer exactly one team is responsible at each moment, and the target team can open the full record without break-the-glass.

## C3-F3 – Notify users
- **Description:** In-app notifications for booking confirmations, cancellations, reminders (24 h before), operation scheduling, transfer events, alarms, escalations, emergency access and device maintenance.
- **Deviation:** E-mail and SMS channels are deferred.

## C3-F4 – Generate transfer summary
- **Description:** Structured hand-over document: main diagnosis, active medication, allergies, open orders, last vital signs (6 h), isolation status, responsible physician.
- **Rules:** Mandatory fields are main diagnosis and responsible physician; acceptance (C3-F2 step 2) is blocked while they are missing.
- **Acceptance criteria:** Generated in under 5 s; missing mandatory data is listed.

## C3-F5 – View and document EHR
- **Description:** Authorised staff view a patient's record (diagnoses, medication, allergies, cases, notes, orders, vital signs, alarms) and add notes (physicians and nurses) and orders (physicians).
- **Rules:** Access per C4-F2; every read and write is audited (C4-F5).

## C3-F6 – Exchange documents with external providers
- **Prototype:** Deferred (no external GP or EPR systems). Consent for sharing (C4-F3) is already stored.
