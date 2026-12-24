-- The new game's own database. Nothing here is shared with migrations/v1.
-- runs.verified: 0 = not checked, 2 = being checked, 1 = genuine, -1 = rejected
-- (see functions/v2/api/runs/verify.js). admin_failures: wrong admin passwords.
CREATE TABLE admin_failures (ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE feedback (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  message    TEXT NOT NULL,
  ip_hash    TEXT,
  user_agent TEXT
);
CREATE TABLE runs (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  session_secret     TEXT NOT NULL UNIQUE,
  created_at         INTEGER NOT NULL,
  finished_at        INTEGER,
  duration_seconds   INTEGER,
  last_checkpoint_at INTEGER,
  checkpoint_count   INTEGER NOT NULL DEFAULT 0,
  claimed_sprint     INTEGER NOT NULL DEFAULT 0,
  claimed_budget     INTEGER,
  claimed_income     INTEGER,
  claimed_salaries   INTEGER,
  claimed_lost       INTEGER,
  claimed_kills      INTEGER,
  suspicious         INTEGER NOT NULL DEFAULT 0,
  suspicious_reason  TEXT,
  player_name        TEXT,
  name_set_at        INTEGER,
  approved           INTEGER NOT NULL DEFAULT 1,
  ip_hash            TEXT,
  user_agent         TEXT,
  ending_reason      TEXT,
  ceo_gender         TEXT,
  ceo_ability_uses   INTEGER,
  ceo_crisis_ms      INTEGER,
  ceo_peak_state     INTEGER,
  seed               INTEGER,
  sim_version        INTEGER,
  action_log         TEXT NOT NULL DEFAULT '',
  action_count       INTEGER NOT NULL DEFAULT 0,
  logged_tick        INTEGER NOT NULL DEFAULT 0,
  replay_state       TEXT,
  replay_step        INTEGER NOT NULL DEFAULT 0,
  verified           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_admin_failures ON admin_failures(ip_hash, created_at);
CREATE INDEX idx_feedback_created_at ON feedback(created_at);
CREATE INDEX idx_feedback_ip_created ON feedback(ip_hash, created_at);
CREATE INDEX idx_runs_created_at ON runs(created_at);
CREATE INDEX idx_runs_ip_created ON runs(ip_hash, created_at);
CREATE INDEX idx_runs_leaderboard ON runs(verified, approved, suspicious, claimed_sprint DESC, claimed_budget DESC);
