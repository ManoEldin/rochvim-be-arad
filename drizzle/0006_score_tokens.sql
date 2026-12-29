CREATE TABLE score_tokens (
  token TEXT PRIMARY KEY,
  nickname_key TEXT,
  session_id TEXT NOT NULL,
  viewer_key TEXT,
  kind TEXT NOT NULL,
  mission_id INTEGER,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
--> statement-breakpoint
CREATE INDEX score_tokens_session ON score_tokens (session_id);
--> statement-breakpoint
CREATE INDEX score_tokens_expires ON score_tokens (expires_at);
