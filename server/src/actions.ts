// Actions for "רוכבים בערד" — the shared daily leaderboard and the live
// presence layer (who is riding in Arad right now, and where).
//
// The board is deliberately open to every viewer, including visitors of the
// published public link (no owner check): anyone who plays can enter a
// nickname and accumulate today's points. Sanity caps keep submissions
// plausible: a single mission can award at most ~1,600 points in-game, a
// discovery batch far less, and a nickname's daily total is capped.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, desc, eq, gt, lt, ne, sql } from "drizzle-orm";
import * as schema from "./schema";

const CHARACTER = z.enum(["boy", "girl", "kippah", "teen", "grandma", "yoni", "shay", "trex"]);
const VEHICLE = z.enum(["bike", "ebike", "scooter", "escooter", "skateboard", "roller"]);

// In-game maxima: mission = 400 + 3*300 + time bonus (bounded by par), so
// 1,700 is a generous ceiling; discovery = 25 points per place, batched.
const MAX_MISSION_POINTS = 1700;
const MAX_DISCOVERY_POINTS = 250;
const MAX_DAILY_POINTS = 30000;
const MISSION_COUNT = 8;


const PRESENCE_STALE_MS = 12000;
const PRESENCE_MAX_RETURNED = 40;

const presencePlayerSchema = z.object({
  sessionId: z.string(),
  nickname: z.string(),
  character: CHARACTER,
  vehicle: VEHICLE,
  x: z.number(),
  z: z.number(),
  y: z.number(),
  heading: z.number(),
  speed: z.number(),
  pedal: z.number(),
  lean: z.number(),
  // Milliseconds since this player's last heartbeat, at response time.
  ageMs: z.number(),
});

const entrySchema = z.object({
  rank: z.number(),
  nickname: z.string(),
  points: z.number(),
  missions: z.number(),
  character: CHARACTER,
  vehicle: VEHICLE,
});

const boardResponse = z.object({
  day: z.string(),
  entries: z.array(entrySchema),
});

function jerusalemDay(now = new Date()): string {
  // en-CA yields YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function sanitizeNickname(raw: string): string {
  return raw
    .replace(/[<>&"'`\\]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20);
}

async function loadBoard(ctx: Ctx, day: string, limit = 20) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.dailyScores)
    .where(eq(schema.dailyScores.day, day))
    .orderBy(desc(schema.dailyScores.points), schema.dailyScores.updatedAt)
    .limit(limit);
  return {
    day,
    entries: rows.map((row, i) => ({
      rank: i + 1,
      nickname: row.nickname,
      points: row.points,
      missions: row.missions,
      character: row.character,
      vehicle: row.vehicle,
    })),
  };
}

export const Actions = {
  getLeaderboard: defineAction({
    description:
      "Returns today's shared leaderboard for the Arad riding game (Asia/Jerusalem day, resets daily): top nicknames by accumulated points.",
    request: z.object({}),
    response: boardResponse,
    async handler(ctx) {
      return loadBoard(ctx, jerusalemDay());
    },
  }),

  submitScore: defineAction({
    description:
      "Adds points earned in the Arad riding game (a finished delivery mission or discovered places) to a nickname's total on today's shared leaderboard, and returns the updated board with the player's rank.",
    request: z.object({
      nickname: z.string().min(1).max(40),
      points: z.number().int().min(1).max(MAX_MISSION_POINTS),
      kind: z.enum(["mission", "discovery"]),
      missionId: z.number().int().min(0).max(MISSION_COUNT - 1).optional(),
      character: CHARACTER,
      vehicle: VEHICLE,
    }),
    response: boardResponse.extend({
      nickname: z.string(),
      total: z.number(),
      rank: z.number(),
      added: z.number(),
      capped: z.boolean(),
    }),
    async handler(ctx, args) {
      const nickname = sanitizeNickname(args.nickname);
      if (nickname.length < 2) {
        throw new Error("בחרו כינוי של לפחות 2 תווים");
      }
      if (args.kind === "mission" && args.missionId === undefined) {
        throw new Error("חסר מזהה משימה");
      }
      const cap = args.kind === "mission" ? MAX_MISSION_POINTS : MAX_DISCOVERY_POINTS;
      if (args.points > cap) {
        throw new Error("ניקוד לא תקין");
      }

      const day = jerusalemDay();
      const key = nickname.toLowerCase();
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.dailyScores)
        .where(
          and(
            eq(schema.dailyScores.day, day),
            eq(schema.dailyScores.nicknameKey, key),
          ),
        )
        .limit(1);
      const row = existing[0];
      const currentTotal = row?.points ?? 0;
      const added = Math.max(
        0,
        Math.min(args.points, MAX_DAILY_POINTS - currentTotal),
      );
      const capped = added < args.points;
      const now = new Date();

      if (row) {
        await db
          .update(schema.dailyScores)
          .set({
            nickname,
            points: currentTotal + added,
            missions: row.missions + (args.kind === "mission" ? 1 : 0),
            character: args.character,
            vehicle: args.vehicle,
            updatedAt: now,
          })
          .where(eq(schema.dailyScores.id, row.id));
      } else {
        const incMissions = args.kind === "mission" ? 1 : 0;
        await db
          .insert(schema.dailyScores)
          .values({
            day,
            nickname,
            nicknameKey: key,
            points: added,
            missions: incMissions,
            character: args.character,
            vehicle: args.vehicle,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [schema.dailyScores.day, schema.dailyScores.nicknameKey],
            set: {
              nickname,
              points: sql`min(${MAX_DAILY_POINTS}, ${schema.dailyScores.points} + ${added})`,
              missions: sql`${schema.dailyScores.missions} + ${incMissions}`,
              character: args.character,
              vehicle: args.vehicle,
              updatedAt: now,
            },
          });
      }

      const total = currentTotal + added;
      const ahead = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.dailyScores)
        .where(
          and(
            eq(schema.dailyScores.day, day),
            gt(schema.dailyScores.points, total),
          ),
        );
      const rank = (ahead[0]?.n ?? 0) + 1;
      const board = await loadBoard(ctx, day);
      ctx.invalidateQueries();
      return { ...board, nickname, total, rank, added, capped };
    },
  }),
  getPlayerPrefs: defineAction({
    description:
      "Returns the remembered character and vehicle for a nickname in the Arad riding game, or found:false when the nickname has no saved choice yet.",
    request: z.object({ nickname: z.string().min(1).max(40) }),
    response: z.object({
      found: z.boolean(),
      character: CHARACTER.nullable(),
      vehicle: VEHICLE.nullable(),
    }),
    async handler(ctx, args) {
      const nickname = sanitizeNickname(args.nickname);
      if (nickname.length < 2) return { found: false, character: null, vehicle: null };
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.playerPrefs)
        .where(eq(schema.playerPrefs.nicknameKey, nickname.toLowerCase()))
        .limit(1);
      const row = rows[0];
      if (!row) return { found: false, character: null, vehicle: null };
      return { found: true, character: row.character, vehicle: row.vehicle };
    },
  }),

  savePlayerPrefs: defineAction({
    description:
      "Remembers a nickname's chosen character and vehicle in the Arad riding game, so the same nickname gets its last choice back on the next visit.",
    request: z.object({
      nickname: z.string().min(1).max(40),
      character: CHARACTER,
      vehicle: VEHICLE,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const nickname = sanitizeNickname(args.nickname);
      if (nickname.length < 2) return { ok: false };
      const db = ctx.db<typeof schema>();
      const values = {
        nicknameKey: nickname.toLowerCase(),
        nickname,
        character: args.character,
        vehicle: args.vehicle,
        updatedAt: new Date(),
      };
      await db
        .insert(schema.playerPrefs)
        .values(values)
        .onConflictDoUpdate({
          target: schema.playerPrefs.nicknameKey,
          set: values,
        });
      return { ok: true };
    },
  }),

  syncPresence: defineAction({
    description:
      "Live presence heartbeat for the Arad riding game: while riding, a client sends its session id, nickname, character, vehicle and position a few times a second and receives the other currently-connected riders (nearest first) plus the total online count; mode 'watch' only reads the count/list (menu), mode 'leave' removes the session. Open to public-link visitors like the leaderboard; stale sessions expire automatically.",
    request: z.object({
      sessionId: z.string().min(8).max(64).regex(/^[A-Za-z0-9-]+$/),
      publicId: z.string().min(8).max(64).regex(/^[A-Za-z0-9-]+$/),
      mode: z.enum(["play", "watch", "leave"]),
      nickname: z.string().min(1).max(40),
      character: CHARACTER,
      vehicle: VEHICLE,
      // Local Arad projection bounds (city + margin), metres.
      x: z.number().min(-3200).max(3800),
      z: z.number().min(-3400).max(3400),
      // Negative inside the sunken stadium bowl (pitch ~3m below street).
      y: z.number().min(-4).max(6),
      heading: z.number().min(-100).max(100),
      speed: z.number().min(-35).max(35),
      pedal: z.number().min(-100000).max(100000),
      lean: z.number().min(-1.5).max(1.5),
    }),
    response: z.object({
      online: z.number(),
      players: z.array(presencePlayerSchema),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      // Expire riders who stopped broadcasting (closed tab, lost network).
      await db
        .delete(schema.presenceSessions)
        .where(
          lt(
            schema.presenceSessions.updatedAt,
            new Date(now.getTime() - PRESENCE_STALE_MS),
          ),
        );
      if (args.mode === "leave") {
        await db
          .delete(schema.presenceSessions)
          .where(eq(schema.presenceSessions.sessionId, args.sessionId));
      } else if (args.mode === "play") {
        // A public id already owned by a different private session cannot
        // be claimed: that would let one visitor impersonate another.
        const claimed = await db
          .select({ sessionId: schema.presenceSessions.sessionId })
          .from(schema.presenceSessions)
          .where(eq(schema.presenceSessions.publicId, args.publicId))
          .limit(1);
        const nickname = sanitizeNickname(args.nickname) || "רוכב";
        const values = {
          sessionId: args.sessionId,
          publicId: args.publicId,
          nickname,
          character: args.character,
          vehicle: args.vehicle,
          x: args.x,
          z: args.z,
          y: args.y,
          heading: args.heading,
          speed: args.speed,
          pedal: args.pedal,
          lean: args.lean,
          updatedAt: now,
        };
        if (!claimed[0] || claimed[0].sessionId === args.sessionId) {
          await db
            .insert(schema.presenceSessions)
            .values(values)
            .onConflictDoUpdate({
              target: schema.presenceSessions.sessionId,
              set: values,
            });
        }
      }
      const rows = await db
        .select()
        .from(schema.presenceSessions)
        .where(ne(schema.presenceSessions.sessionId, args.sessionId))
        .limit(300);
      const online = rows.length + (args.mode === "play" ? 1 : 0);
      // Nearest riders first; the client renders only those in range but
      // counts everyone. No invalidateQueries here: presence is polled by
      // each client on its own heartbeat, and invalidating would refetch
      // the leaderboard several times a second for every viewer.
      const players = rows
        // Only the non-authorizing public id leaves the server; the
        // private session id is never disclosed to other clients.
        .filter((row) => row.publicId !== null)
        .map((row) => ({
          sessionId: row.publicId as string,
          nickname: row.nickname,
          character: row.character,
          vehicle: row.vehicle,
          x: row.x,
          z: row.z,
          y: row.y,
          heading: row.heading,
          speed: row.speed,
          pedal: row.pedal,
          lean: row.lean,
          ageMs: Math.max(0, now.getTime() - row.updatedAt.getTime()),
          dist2: (row.x - args.x) ** 2 + (row.z - args.z) ** 2,
        }))
        .sort((a, b) => a.dist2 - b.dist2)
        .slice(0, PRESENCE_MAX_RETURNED)
        .map(({ dist2: _dist2, ...player }) => player);
      return { online, players };
    },
  }),

} satisfies ActionsModule;
