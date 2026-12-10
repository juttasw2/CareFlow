# C2 – Alarms and Escalation

<!-- The requirement blocks match shared/requirements.ts, which the app shows on its Requirements page. Change both together. -->

Source: A1 specification v0.6, section 4.

A score of 5 or more, or 3 points in a single parameter (red score), raises an alarm. If no nurse acknowledges it within 10 minutes, or the score is 7 or more, it is escalated to the doctor on duty. Model: state machine of an alarm (A1 Figure 3, [PNG](../../docs/figure-3-alarm-state-machine-v0.6.png)), reproduced in [../design.md](../design.md#alarm-state-machine-a1-figure-3).

## C2-F1 – Ward Dashboard

- **Description:** Nurses and doctors view all beds of the ward as tiles, with name of the patient, last recorded vital signs, NEWS2 score and alarm state, sorted by score with the highest first. Colours: green for low risk, yellow for a red score in one parameter, orange for medium and red for high risk. The dashboard updates every 5 seconds.
- **Scenarios:** S1, S2
- **In the app:** `/ward`
- **Verified by:** `tests/integration/api.test.ts › C2-F1 dashboard`; `tests/e2e/scenarios.spec.ts › S1`
- **Status:** implemented
- **Note:** Updates are pushed over WebSocket as soon as a score changes; as a fallback the page refreshes every 30 seconds, and every 5 seconds while the push channel is down.

## C2-F2 – Raise Alarm

- **Description:** Threshold: a total of 5 or more, or a red score in one parameter. Priority high for 7 or more, otherwise medium. While an alarm is open no other alarm is raised for the admission; if the risk rises from medium to high, the priority is raised. An incomplete score raises no alarm but shows "values missing". A raised alarm is shown with sound on the dashboard and tablets.
- **Acceptance criteria:** During a simulator run with 20 planned deteriorations above the threshold, exactly 20 alarms are raised, and none while the score stays below the threshold.
- **Scenarios:** S2
- **In the app:** `/alarms`
- **Verified by:** `tests/unit/alarms.test.ts › C2-F2`
- **Status:** implemented
- **Note:** Clarification: after an alarm is closed while the score is still above the threshold, a new alarm is raised only when the risk rises further or after the score first fell below the threshold. Otherwise every 5-second reading would raise a new alarm. Change after the user test (10-Dec-2026): an open alarm that falls below the threshold and rises again alerts the nurses again (message and tone), and the tone repeats every 30 seconds until the alarm is acknowledged.

## C2-F3 – Acknowledge Alarm

- **Description:** A nurse acknowledges a raised alarm. The system stores who acknowledged it and when, and stops the escalation timer. The alarm remains open until it is closed.
- **Scenarios:** S2
- **In the app:** `/alarms`
- **Verified by:** `tests/unit/alarms.test.ts › C2-F3`
- **Status:** implemented

## C2-F4 – Escalate to Doctor

- **Description:** A medium-priority alarm not acknowledged within 10 minutes is escalated to the doctor who checked in for the ward in the current shift. A high-priority alarm is escalated immediately, besides alerting the nurses. The escalation contains patient, bed, score and a link to the trend.
- **Acceptance criteria:** In 20 of 20 unacknowledged medium test alarms the doctor receives the escalation between 10:00 and 10:30 minutes after raising. Acknowledged alarms are not escalated.
- **Scenarios:** S2
- **In the app:** `/escalations`
- **Verified by:** `tests/unit/alarms.test.ts › C2-F4`
- **Status:** implemented

## C2-F5 – Close Alarm with Note

- **Description:** A nurse or a doctor closes an acknowledged or escalated alarm with a mandatory note about the actions taken. Closed alarms remain in the history of the patient and in the handover summary.
- **Scenarios:** S2
- **In the app:** `/alarms`
- **Verified by:** `tests/unit/alarms.test.ts › C2-F5`; `tests/e2e/scenarios.spec.ts › S2`
- **Status:** implemented
- **Note:** Change after the user test (10-Dec-2026): an alarm that nobody has acknowledged yet is closed by CareFlow itself when the score falls below the threshold, with an automatic note; a new deterioration then raises a new alarm. Acknowledged and escalated alarms are still closed by a person with a note.
