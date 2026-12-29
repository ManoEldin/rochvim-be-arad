DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE daily_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  missions INTEGER NOT NULL DEFAULT 0,
  character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX daily_scores_day_nick ON daily_scores (day, nickname_key);
--> statement-breakpoint
CREATE INDEX daily_scores_day_points ON daily_scores (day, points DESC);
