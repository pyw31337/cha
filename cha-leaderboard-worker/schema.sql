-- cha-leaderboard D1 schema
-- wrangler d1 execute cha-leaderboard --file=schema.sql --remote
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  distance INTEGER NOT NULL DEFAULT 0,
  -- 'sim' = legacy clients (sim distance, 1 km = 320 units); 'm' = metres
  distance_unit TEXT NOT NULL DEFAULT 'sim',
  max_combo INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (score DESC, date ASC);
