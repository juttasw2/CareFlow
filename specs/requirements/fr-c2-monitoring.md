# C2 – Smart Medical Equipment and Patient Monitoring

Bedside monitors, wearables and pumps send data through a device gateway. CareFlow stores observations and alerts staff. Model: sequence diagram in [../design.md](../design.md#alarm-sequence-c2-f5) (A1 Figure 4).

## C2-F1 – Register smart device
- **Description:** Biomedical engineers register a device with type, manufacturer, serial number, location, network ID and calibration due date.
- **Rules:** Only engineers; all fields mandatory; serial numbers are unique.

## C2-F2 – Pair device with patient
- **Description:** A nurse links a registered device to a patient and bed so that its data is assigned to the correct record.
- **Inputs:** deviceId, patientId, optional bedId (in the ward: barcode scan; in the prototype: selection lists).
- **Rules:** At most one patient per device; only devices with status *available* and calibration not overdue; unpairing on transfer (C3-F2) or manually.
- **Acceptance criteria:** Pairing an already paired or out-of-calibration device is rejected with a reason; 100 % of observations are stored under the patient of the active pairing.

## C2-F3 – Capture vital signs automatically
- **Description:** Data from paired devices is received, validated and stored as observations without manual input.
- **Inputs:** Device message: serial number, timestamp, battery level, readings (vital sign, value, quality flag).
- **Rules:** Values outside the physiologically possible range (HR 20–300, SpO₂ 50–100, systolic BP 40–300, temperature 30–45 °C) are stored as artefacts and ignored for alarms. Data of unpaired devices is not assigned to anyone. The gateway authenticates with a key.
- **Acceptance criteria:** With 200 devices sending 1 value/s (10 s test), no message is lost and every observation references a valid pairing.
- **Deviation:** Nurse validation of charted values per shift is deferred.

## C2-F4 – Configure alarm thresholds
- **Description:** Physicians set patient-specific thresholds per vital sign; defaults come from the ward profile (HR 45–130, SpO₂ ≥ 90, BP 90–180, temperature 35.5–38.5, delay 30 s).
- **Rules:** Only physicians of the treatment team; min < max; delay 0–600 s.

## C2-F5 – Raise and escalate critical alarm
- **Description:** When a vital sign violates its threshold, the system alerts the nurses of the department and escalates if the alarm is not acknowledged.
- **Rules:**
  - An alarm is raised only if the violation lasts at least the delay (default 30 s) – reduces alarm fatigue.
  - One open alarm per patient and vital sign.
  - Priority *high* if the value deviates ≥ 5 % beyond the limit, else *medium*.
  - Escalation to the responsible (on-call) physician after 120 s, to all physicians of the department after 300 s.
- **Outputs:** Alarm record with raised / escalated / acknowledged times and the acknowledging person.
- **Acceptance criteria:** Escalation happens between 120 and 130 s after raising (escalation job runs every 5 s); see NF-P1 for latency.

## C2-F6 – Monitor device status
- **Description:** The system shows connection state (online if a message arrived in the last 60 s), battery level and calibration state (due within 14 days / overdue) and notifies engineers once per issue.

## C2-F7 – Ward monitoring dashboard
- **Description:** The nursing post shows, for each occupied bed of the ward, the latest vital signs, a 24 h trend (sampled to 60 points), thresholds, open alarms and paired devices. The view refreshes every 2 s.
