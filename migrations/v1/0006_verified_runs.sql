-- Server-side replay of runs (functions/v1/_shared/sim.js): the random seed the
-- run was given, the player's logged actions, and how far the referee has got.
-- verified: 0 = not checked, 2 = being checked, 1 = genuine, -1 = rejected.
ALTER TABLE runs ADD COLUMN seed INTEGER;
ALTER TABLE runs ADD COLUMN sim_version INTEGER;
ALTER TABLE runs ADD COLUMN action_log TEXT NOT NULL DEFAULT '';
ALTER TABLE runs ADD COLUMN action_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN logged_tick INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN replay_state TEXT;
ALTER TABLE runs ADD COLUMN replay_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;

-- Runs from before replays existed can't be checked, so keep the ones that
-- are on the board today rather than wiping it.
UPDATE runs SET verified = 1 WHERE finished_at IS NOT NULL AND suspicious = 0;

DROP INDEX idx_runs_leaderboard;
CREATE INDEX idx_runs_leaderboard ON runs(verified, approved, suspicious, claimed_sprint DESC, claimed_budget DESC);

-- Wrong admin passwords, so guessing can be slowed down per address.
CREATE TABLE admin_failures (ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX idx_admin_failures ON admin_failures(ip_hash, created_at);
