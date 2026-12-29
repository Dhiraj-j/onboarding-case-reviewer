CREATE TABLE cases (
  id          TEXT PRIMARY KEY,
  reference   TEXT NOT NULL UNIQUE,
  payload     TEXT NOT NULL CHECK (json_valid(payload)),
  status      TEXT NOT NULL CHECK (status IN
                ('submitted', 'in_review', 'awaiting_decision', 'manual_review', 'approved', 'rejected')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE workflow_runs (
  id                     TEXT PRIMARY KEY,
  case_id                TEXT NOT NULL REFERENCES cases (id),
  mode                   TEXT NOT NULL CHECK (mode IN ('human_approval_required', 'human_review_on_exception')),
  status                 TEXT NOT NULL CHECK (status IN ('running', 'awaiting_decision', 'completed', 'failed')),
  provider               TEXT NOT NULL,
  recommendation         TEXT,
  recommendation_source  TEXT CHECK (recommendation_source IN ('agent', 'supervisor')),
  autonomy               TEXT,
  error                  TEXT,
  started_at             TEXT NOT NULL,
  finished_at            TEXT
);

CREATE INDEX idx_runs_case ON workflow_runs (case_id, started_at);

-- A case can only have one open review at a time.
CREATE UNIQUE INDEX idx_runs_one_open ON workflow_runs (case_id)
  WHERE status IN ('running', 'awaiting_decision');

CREATE TABLE agent_executions (
  id             TEXT PRIMARY KEY,
  run_id         TEXT NOT NULL REFERENCES workflow_runs (id),
  agent          TEXT NOT NULL,
  agent_version  TEXT NOT NULL,
  pass           INTEGER NOT NULL,
  attempt        INTEGER NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  input          TEXT NOT NULL,
  output         TEXT,
  error_code     TEXT,
  error_message  TEXT,
  started_at     TEXT NOT NULL,
  duration_ms    INTEGER NOT NULL,
  UNIQUE (run_id, agent, pass, attempt)
);

CREATE TABLE run_events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id   TEXT NOT NULL REFERENCES workflow_runs (id),
  type     TEXT NOT NULL,
  actor    TEXT NOT NULL,
  message  TEXT NOT NULL,
  data     TEXT NOT NULL,
  at       TEXT NOT NULL
);

CREATE INDEX idx_events_run ON run_events (run_id, id);

CREATE TABLE decisions (
  id                        TEXT PRIMARY KEY,
  run_id                    TEXT NOT NULL UNIQUE REFERENCES workflow_runs (id),
  case_id                   TEXT NOT NULL REFERENCES cases (id),
  action                    TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'refer')),
  source                    TEXT NOT NULL CHECK (source IN ('human', 'policy')),
  decided_by                TEXT NOT NULL,
  rationale                 TEXT NOT NULL,
  overrode_recommendation   INTEGER NOT NULL,
  at                        TEXT NOT NULL
);

-- The audit trail is append-only.
CREATE TRIGGER run_events_no_update BEFORE UPDATE ON run_events
  BEGIN SELECT RAISE(ABORT, 'run_events is append-only'); END;
CREATE TRIGGER run_events_no_delete BEFORE DELETE ON run_events
  BEGIN SELECT RAISE(ABORT, 'run_events is append-only'); END;
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
