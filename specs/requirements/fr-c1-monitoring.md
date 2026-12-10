# C1 – Monitoring and Scoring

<!-- The requirement blocks match shared/requirements.ts, which the app shows on its Requirements page. Change both together. -->

Source: A1 specification v0.6, section 4.

Bedside monitors send five vital signs; nurses add the level of consciousness and supplemental oxygen. CareFlow calculates NEWS2 (Royal College of Physicians, 2017) whenever a new value arrives. Models: information flow diagram (A1 Figure 1), domain model (A1 Figure 5, see [../design.md](../design.md#domain-model)). Scoring chart: A1 Table 2, implemented in `shared/news2.ts`.

## C1-F1 – Register Monitor

- **Description:** Administrators register a monitor with serial number and type. The system creates an API key, which the monitor provides with every reading. A monitor can be deactivated in case it is repaired or decommissioned.
- **Scenarios:** S1
- **In the app:** `/admin/monitors`
- **Verified by:** `tests/integration/api.test.ts › C1-F1`; `tests/unit/readings.test.ts › deactivated monitor`
- **Status:** implemented

## C1-F2 – Admit Patient and Assign Monitor

- **Description:** A nurse admits a patient to an unoccupied bed of the ward with patient number, name, date of birth and pregnancy status, and assigns a free monitor to the admission. A monitor is associated with at most one admission at any moment; an assignment terminates with discharge or removal of the monitor.
- **Scenarios:** S1
- **In the app:** `/ward`
- **Verified by:** `tests/unit/admissions.test.ts`; `tests/e2e/scenarios.spec.ts › S1`
- **Status:** implemented

## C1-F3 – Receive Vital Signs

- **Description:** The system receives vital sign readings from monitors and keeps them associated with the admission assigned to the monitor. Invalid API key or deactivated monitor: rejected and logged. No assignment: rejected. Improbable values are rejected.
- **Acceptance criteria:** When 24 simulated monitors send data for 10 minutes, all correct readings are stored and all invalid readings are rejected with an error message.
- **Scenarios:** S1, S2
- **In the app:** `/admin/monitors`
- **Verified by:** `tests/unit/readings.test.ts`; `tests/integration/nfr.test.ts › C1-F3 24 monitors for 10 minutes`
- **Status:** implemented

## C1-F4 – Enter Manual Observations

- **Description:** A nurse records the level of consciousness (alert, new confusion, voice, pain or unresponsive) and whether the patient takes supplemental oxygen. The values remain valid until changed again by a nurse; every change triggers calculation of the NEWS2 score.
- **Scenarios:** S1, S2
- **In the app:** `/ward`
- **Verified by:** `tests/unit/alarms.test.ts › oxygen recalculates`; `tests/e2e/scenarios.spec.ts › S2`
- **Status:** implemented

## C1-F5 – Calculate NEWS2

- **Description:** Every parameter gets 0 to 3 points from the NEWS2 chart (SpO₂ scale 1), total 0 to 20. Risk: low 0 to 4, medium 5 or 6, high 7 or more. A parameter with 3 points is a red score. A value missing in the last 15 minutes gives an incomplete score. No score under 16 years or during pregnancy. Recalculated with each new reading or observation.
- **Acceptance criteria:** From 30 test cases derived from the NEWS2 scoring chart, including all boundary values, the calculated total and risk level match the expected result in 30 out of 30 cases.
- **Scenarios:** S1, S2
- **In the app:** `/ward`
- **Verified by:** `tests/unit/news2.test.ts (30 chart cases + boundaries)`
- **Status:** implemented

## C1-F6 – View Patient Trend

- **Description:** Nurses and doctors can view a chart showing each vital sign and the NEWS2 score over the last 24 hours, with alarms noted on the time axis.
- **Scenarios:** S2
- **In the app:** `/ward`
- **Verified by:** `tests/integration/api.test.ts › C1-F6 trend`
- **Status:** implemented
