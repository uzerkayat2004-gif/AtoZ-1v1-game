-- AtoZ 1v1 Standalone Web — Security Hardening & Missing Tables (v2)

-- Bind each player row to a device-scoped secret hash to prevent session hijacking
ALTER TABLE players ADD COLUMN device_secret_hash TEXT;

-- Lock pre-existing legacy rows so nobody can hijack them via POST /api/session
UPDATE players
SET device_secret_hash = 'legacy-locked'
WHERE device_secret_hash IS NULL;

-- Server-side race start receipts so wall-clock timing cannot be self-declared
CREATE TABLE IF NOT EXISTS race_starts (
  race_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  expected_length INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_race_starts_expires
  ON race_starts (expires_at ASC);

-- Cross-device sync profiles (moved out of runtime CREATE TABLE)
CREATE TABLE IF NOT EXISTS sync_profiles (
  sync_code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_profiles_user
  ON sync_profiles (user_id);

-- Daily anonymous metrics (moved out of runtime CREATE TABLE)
CREATE TABLE IF NOT EXISTS daily_metrics (
  day_key TEXT NOT NULL,
  event_name TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, event_name)
);
