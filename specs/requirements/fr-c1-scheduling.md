# C1 – Patient Administration and Scheduling

Administrative staff, physicians and patients manage admissions, consultations, operations and beds.
Scope status per requirement: see [../traceability.md](../traceability.md).

## C1-F1 – Register and admit patient
- **Description:** Administrative staff create or update a patient master record (identity, insurance, contact, AHV number) and open an inpatient or outpatient case.
- **Prototype:** Deferred. Patients and cases come from the seed data.

## C1-F2 – Search available slots
- **Description:** Patients and staff search free consultation slots filtered by department, physician and date range.
- **Inputs:** departmentId, physicianId, from, to (all optional).
- **Rules:** Only future slots without a booked appointment; ordered by start time.
- **Acceptance criteria:** In the seeded data, booked slots and past slots never appear; results are sorted.

## C1-F3 – Book appointment
- **Description:** A patient (via portal) or a staff member books a consultation slot.
- **Inputs:** slotId, patientId (staff only), appointment type, optional comment.
- **Preconditions:** User authenticated (C4-F1); slot in the future and free.
- **Rules / steps:**
  1. Re-check availability at commit time.
  2. A patient may hold at most 3 open bookings per department.
  3. Urgent types can only be booked by staff.
- **Outputs:** Confirmed appointment; in-app confirmation to the patient (C3-F3).
- **Acceptance criteria:** Two concurrent bookings of the same slot result in exactly one confirmation; the second user receives "slot no longer available" with 3 alternative slots.

## C1-F4 – Reschedule or cancel appointment
- **Description:** Patients can cancel or reschedule up to 24 h before; staff can change appointments at any time.
- **Rules:** A failed reschedule leaves the original appointment unchanged. Patients can only change their own appointments.
- **Acceptance criteria:** Patient cancellation 23 h before start is rejected; staff cancellation is accepted; the patient is notified.
- **Deviation:** Moving all appointments of an absent physician in one action is deferred.

## C1-F5 – Request operation
- **Description:** A physician creates an operation request with procedure, urgency, estimated duration, required equipment, surgeon and anaesthetist.
- **Rules:** Only physicians; duration 1–720 min; surgeon and anaesthetist must be physicians.

## C1-F6 – Schedule operation
- **Description:** The scheduler plans an operation request into an OR slot in which all required resources are available.
- **Rules / steps:**
  1. The system proposes up to 5 weekday slots (08:00–17:00, 30-min steps, next 14 days) where the room has the required equipment and room, surgeon and anaesthetist are free (including the physicians' consultation appointments).
  2. The scheduler confirms one slot; the conflict check is repeated at commit time.
- **Outputs:** Scheduled operation; notifications to requester, ward nurses, anaesthetist and patient.
- **Acceptance criteria:** No resource is assigned twice in an overlapping interval.
- **Deviation:** Displacement of elective operations by emergencies and pre-operative checks are deferred.

## C1-F7 – Manage beds
- **Description:** Staff see bed occupancy per ward (free, occupied, reserved, blocked) with patient names. Beds are reserved and occupied through transfers (C3-F2).
- **Deviation:** Manual blocking and releasing in the UI is deferred.
