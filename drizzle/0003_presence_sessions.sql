CREATE TABLE presence_sessions (
  session_id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike',
  x REAL NOT NULL DEFAULT 0,
  z REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  heading REAL NOT NULL DEFAULT 0,
  speed REAL NOT NULL DEFAULT 0,
  pedal REAL NOT NULL DEFAULT 0,
  lean REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX presence_sessions_updated ON presence_sessions (updated_at);
