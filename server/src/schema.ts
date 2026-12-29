// Drizzle schema for "רוכבים בערד" — shared daily leaderboard.
// One row per nickname per day (Asia/Jerusalem calendar day); points
// accumulate across missions and place discoveries within the day.

import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const dailyScores = sqliteTable(
  "daily_scores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Asia/Jerusalem calendar day, YYYY-MM-DD.
    day: text("day").notNull(),
    // Display nickname as entered (sanitized).
    nickname: text("nickname").notNull(),
    // Normalized nickname (lowercased, collapsed spaces) — identity key.
    nicknameKey: text("nickname_key").notNull(),
    points: integer("points").notNull().default(0),
    missions: integer("missions").notNull().default(0),
    character: text("character", {
      enum: ["boy", "girl", "kippah", "teen", "grandma", "yoni", "shay", "trex"],
    })
      .notNull()
      .default("boy"),
    vehicle: text("vehicle", {
      enum: ["bike", "ebike", "scooter", "escooter", "skateboard", "roller"],
    })
      .notNull()
      .default("bike"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("daily_scores_day_nick").on(t.day, t.nicknameKey)],
);

// Remembered character/vehicle choice per nickname. Keyed by
// the normalized nickname, like the leaderboard; open to public visitors.
export const playerPrefs = sqliteTable("player_prefs", {
  nicknameKey: text("nickname_key").primaryKey(),
  nickname: text("nickname").notNull(),
  character: text("character", {
    enum: ["boy", "girl", "kippah", "teen", "grandma", "yoni", "shay", "trex"],
  })
    .notNull()
    .default("boy"),
  vehicle: text("vehicle", {
    enum: ["bike", "ebike", "scooter", "escooter", "skateboard", "roller"],
  })
    .notNull()
    .default("bike"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Live presence: one row per connected client session (a random session id
// generated per page load, so the same nickname on two devices is two
// riders). Rows are heartbeated a few times a second while riding and
// deleted when stale, so this table only ever holds who is here now.
export const presenceSessions = sqliteTable(
  "presence_sessions",
  {
    // Private per-page-load id: authorizes play/leave, never returned
    // to other clients.
    sessionId: text("session_id").primaryKey(),
    // Non-authorizing id other clients see for rendering/deduplication.
    publicId: text("public_id"),
    nickname: text("nickname").notNull(),
    character: text("character", {
      enum: ["boy", "girl", "kippah", "teen", "grandma", "yoni", "shay", "trex"],
    })
      .notNull()
      .default("boy"),
    vehicle: text("vehicle", {
      enum: ["bike", "ebike", "scooter", "escooter", "skateboard", "roller"],
    })
      .notNull()
      .default("bike"),
    // Metres in the game's local Arad projection.
    x: real("x").notNull().default(0),
    z: real("z").notNull().default(0),
    y: real("y").notNull().default(0),
    heading: real("heading").notNull().default(0),
    speed: real("speed").notNull().default(0),
    pedal: real("pedal").notNull().default(0),
    lean: real("lean").notNull().default(0),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index("presence_sessions_updated").on(t.updatedAt),
    uniqueIndex("presence_sessions_public").on(t.publicId),
  ],
);
