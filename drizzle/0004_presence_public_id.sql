ALTER TABLE presence_sessions ADD COLUMN public_id TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX presence_sessions_public ON presence_sessions (public_id);
