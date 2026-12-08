/**
 * Database schema, derived from the conceptual class diagram (A1 Figure 3).
 * The patient table holds exactly the attributes of the domain model: patient number, name,
 * date of birth and pregnancy status. No diagnosis, insurance or contact data (C5-NF3).
 * The access log is append-only, enforced by the database itself (C5-NF2).
 */
export const SCHEMA_VERSION = 1;

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ward (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  beds INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_account (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('nurse', 'head_nurse', 'doctor', 'admin')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempt (
  username TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  first_failure_at TEXT NOT NULL,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS patient (
  id TEXT PRIMARY KEY,
  patient_number TEXT NOT NULL UNIQUE,
  family_name TEXT NOT NULL,
  given_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  pregnant INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admission (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES patient(id),
  ward_id TEXT NOT NULL REFERENCES ward(id),
  bed INTEGER NOT NULL,
  admitted_at TEXT NOT NULL,
  admitted_by TEXT NOT NULL REFERENCES user_account(id),
  discharged_at TEXT,
  discharged_by TEXT REFERENCES user_account(id),
  alarm_suppressed_level INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS admission_one_per_bed ON admission(ward_id, bed) WHERE discharged_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admission_one_per_patient ON admission(patient_id) WHERE discharged_at IS NULL;

CREATE TABLE IF NOT EXISTS monitor (
  id TEXT PRIMARY KEY,
  serial_number TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  api_key_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  registered_at TEXT NOT NULL,
  registered_by TEXT REFERENCES user_account(id)
);

CREATE TABLE IF NOT EXISTS monitor_assignment (
  id TEXT PRIMARY KEY,
  monitor_id TEXT NOT NULL REFERENCES monitor(id),
  admission_id TEXT NOT NULL REFERENCES admission(id),
  assigned_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS assignment_one_per_monitor ON monitor_assignment(monitor_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assignment_one_per_admission ON monitor_assignment(admission_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS vital_sign_reading (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admission_id TEXT NOT NULL REFERENCES admission(id),
  monitor_id TEXT NOT NULL REFERENCES monitor(id),
  parameter TEXT NOT NULL,
  value REAL NOT NULL,
  measured_at TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reading_by_admission ON vital_sign_reading(admission_id, parameter, measured_at);
CREATE INDEX IF NOT EXISTS reading_by_monitor ON vital_sign_reading(monitor_id, received_at);

CREATE TABLE IF NOT EXISTS rejected_reading (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL,
  monitor_id TEXT,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS manual_observation (
  id TEXT PRIMARY KEY,
  admission_id TEXT NOT NULL REFERENCES admission(id),
  consciousness TEXT NOT NULL CHECK (consciousness IN ('alert', 'confusion', 'voice', 'pain', 'unresponsive')),
  supplemental_oxygen INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES user_account(id)
);
CREATE INDEX IF NOT EXISTS observation_by_admission ON manual_observation(admission_id, recorded_at);

CREATE TABLE IF NOT EXISTS news2_score (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admission_id TEXT NOT NULL REFERENCES admission(id),
  status TEXT NOT NULL,
  total INTEGER,
  risk TEXT,
  red_score INTEGER NOT NULL,
  parameters TEXT NOT NULL,
  missing TEXT NOT NULL,
  not_applicable_reason TEXT,
  calculated_at TEXT NOT NULL,
  last_calculated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS score_by_admission ON news2_score(admission_id, calculated_at);

CREATE TABLE IF NOT EXISTS alarm (
  id TEXT PRIMARY KEY,
  admission_id TEXT NOT NULL REFERENCES admission(id),
  score_id INTEGER REFERENCES news2_score(id),
  priority TEXT NOT NULL CHECK (priority IN ('medium', 'high')),
  state TEXT NOT NULL CHECK (state IN ('raised', 'acknowledged', 'escalated', 'closed')),
  raised_at TEXT NOT NULL,
  trigger_total INTEGER NOT NULL,
  trigger_red_score INTEGER NOT NULL,
  trigger_summary TEXT NOT NULL,
  priority_raised_at TEXT,
  acknowledged_at TEXT,
  acknowledged_by TEXT REFERENCES user_account(id),
  escalated_at TEXT,
  escalated_to TEXT REFERENCES user_account(id),
  closed_at TEXT,
  closed_by TEXT REFERENCES user_account(id),
  closing_note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS alarm_one_open_per_admission ON alarm(admission_id) WHERE state <> 'closed';
CREATE INDEX IF NOT EXISTS alarm_by_time ON alarm(raised_at);

CREATE TABLE IF NOT EXISTS note (
  id TEXT PRIMARY KEY,
  admission_id TEXT NOT NULL REFERENCES admission(id),
  author_id TEXT NOT NULL REFERENCES user_account(id),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS note_by_admission ON note(admission_id, created_at);

CREATE TABLE IF NOT EXISTS shift_check_in (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user_account(id),
  ward_id TEXT NOT NULL REFERENCES ward(id),
  shift_key TEXT NOT NULL,
  role TEXT NOT NULL,
  checked_in_at TEXT NOT NULL,
  UNIQUE (user_id, shift_key)
);

CREATE TABLE IF NOT EXISTS handover (
  id TEXT PRIMARY KEY,
  ward_id TEXT NOT NULL REFERENCES ward(id),
  from_shift TEXT NOT NULL,
  to_shift TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (ward_id, from_shift)
);

CREATE TABLE IF NOT EXISTS handover_item (
  id TEXT PRIMARY KEY,
  handover_id TEXT NOT NULL REFERENCES handover(id),
  admission_id TEXT NOT NULL REFERENCES admission(id),
  outgoing_nurse TEXT REFERENCES user_account(id),
  remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 500),
  remark_by TEXT REFERENCES user_account(id),
  remark_at TEXT,
  confirmed_by TEXT REFERENCES user_account(id),
  confirmed_at TEXT,
  flagged_at TEXT,
  UNIQUE (handover_id, admission_id)
);

CREATE TABLE IF NOT EXISTS access_log (
  seq INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user_account(id),
  role TEXT NOT NULL,
  patient_id TEXT REFERENCES patient(id),
  action TEXT NOT NULL CHECK (action IN ('view', 'create', 'change', 'export')),
  what TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS access_by_patient ON access_log(patient_id, at);

CREATE TRIGGER IF NOT EXISTS access_log_no_update BEFORE UPDATE ON access_log
BEGIN SELECT RAISE(ABORT, 'The access log is append-only (C5-NF2)'); END;
CREATE TRIGGER IF NOT EXISTS access_log_no_delete BEFORE DELETE ON access_log
BEGIN SELECT RAISE(ABORT, 'The access log is append-only (C5-NF2)'); END;
`;
