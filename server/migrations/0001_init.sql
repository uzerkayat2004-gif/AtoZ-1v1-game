-- AtoZ 1v1 Standalone Web — Cloudflare D1 Schema (v1)

CREATE TABLE IF NOT EXISTS players (
  user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'US',
  continent_name TEXT NOT NULL DEFAULT 'North America',
  rating INTEGER NOT NULL DEFAULT 1000,
  ranked_wins INTEGER NOT NULL DEFAULT 0,
  ranked_losses INTEGER NOT NULL DEFAULT 0,
  sprint_pb_ms INTEGER,
  cup_wins INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_scores (
  day_key TEXT NOT NULL,
  board_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  best_ms INTEGER NOT NULL,
  accuracy_pct INTEGER NOT NULL DEFAULT 100,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, board_id, user_id)
);

CREATE TABLE IF NOT EXISTS daily_wins (
  day_key TEXT NOT NULL,
  month_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, user_id)
);

CREATE TABLE IF NOT EXISTS race_receipts (
  race_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_challenges (
  id TEXT PRIMARY KEY,
  join_code TEXT UNIQUE NOT NULL,
  host_user_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_daily_scores_rank
  ON daily_scores (day_key, board_id, best_ms ASC, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_daily_wins_day
  ON daily_wins (day_key, wins DESC, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_daily_wins_month
  ON daily_wins (month_key, user_id);

CREATE INDEX IF NOT EXISTS idx_players_rating
  ON players (rating DESC, ranked_wins DESC);

CREATE INDEX IF NOT EXISTS idx_players_sprint
  ON players (sprint_pb_ms ASC);

CREATE INDEX IF NOT EXISTS idx_players_cup
  ON players (cup_wins DESC);

CREATE INDEX IF NOT EXISTS idx_custom_challenges_host
  ON custom_challenges (host_user_id, created_at DESC);
