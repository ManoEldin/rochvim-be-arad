CREATE TABLE player_prefs (
  nickname_key TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike',
  updated_at INTEGER NOT NULL
);
