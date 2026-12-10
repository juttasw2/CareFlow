# C3 – Handover and Reporting

<!-- The requirement blocks match shared/requirements.ts, which the app shows on its Requirements page. Change both together. -->

Source: A1 specification v0.6, section 4.

At the end of each shift CareFlow prepares a handover summary per patient; the outgoing nurse adds remarks and the incoming nurse confirms each patient. The head nurse sees a weekly ward report. Model: sequence diagram of the handover (A1 Figure 4), reproduced in [../design.md](../design.md#handover-sequence-a1-figure-4).

## C3-F1 – Generate Handover Summary

- **Description:** Shifts: early 07:00 to 15:00, late 15:00 to 23:00, night 23:00 to 07:00. The summary is available 30 minutes before the end of the shift and may be filtered by bed. Per patient: current score and risk, highest score of the shift, trend, all alarms of the shift with outcome and closing note, and changed manual observations. Listed by current score, highest first.
- **Acceptance criteria:** For a test night with 8 patients and 5 alarms the summary includes all 8 patients and all 5 alarms with their outcome.
- **Scenarios:** S3
- **In the app:** `/handover`
- **Verified by:** `tests/unit/handover.test.ts › C3-F1`
- **Status:** implemented

## C3-F2 – Add Handover Remark

- **Description:** The outgoing nurse adds a remark of at most 500 characters to a patient's handover item, e.g. a pending task or a planned review.
- **Scenarios:** S3
- **In the app:** `/handover`
- **Verified by:** `tests/unit/handover.test.ts › C3-F2`
- **Status:** implemented

## C3-F3 – Confirm Handover

- **Description:** The incoming nurse confirms each handover item; the system stores who handed over which patient to whom and when. Only a nurse signed in for the next shift can confirm. Items not confirmed 30 minutes after the start of the shift appear on the head nurse's list.
- **Acceptance criteria:** After a test handover of 8 patients, 8 confirmations with both nurses and a time are stored, and an unconfirmed item appears on the head nurse's list 30 minutes after the start of the shift.
- **Scenarios:** S3
- **In the app:** `/handover`
- **Verified by:** `tests/unit/handover.test.ts › C3-F3`; `tests/e2e/scenarios.spec.ts › S3`
- **Status:** implemented

## C3-F4 – Ward Report

- **Description:** The head nurse receives a report for the selected week: number of alarms by priority, median and maximum time until acknowledgement, number of escalations, and share of handover items confirmed in time. Downloadable as CSV.
- **Scenarios:** S3
- **In the app:** `/report`
- **Verified by:** `tests/unit/report.test.ts`; `tests/integration/api.test.ts › C3-F4 CSV`
- **Status:** implemented
