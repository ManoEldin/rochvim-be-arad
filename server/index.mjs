// Standalone server for רוכבים בערד — no Muse needed.
// Serves the built client (client/dist) and the five game actions
// (leaderboard, score, prefs, live presence) over POST /actions,
// backed by a local SQLite file (DATABASE_PATH or server/game.db).
// Requires Node 22+.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const CHARACTERS = new Set([
  "boy",
  "girl",
  "kippah",
  "teen",
  "grandma",
  "yoni",
  "shay",
  "trex",
]);
const VEHICLES = new Set([
  "bike",
  "ebike",
  "scooter",
  "escooter",
  "skateboard",
  "roller",
]);

const MAX_MISSION_POINTS = 1700;
const MAX_DISCOVERY_POINTS = 250;
const MAX_DAILY_POINTS = 30000;
const MISSION_COUNT = 8;
const PRESENCE_STALE_MS = 12000;
const PRESENCE_MAX_RETURNED = 40;
const MAX_BODY_BYTES = 16 * 1024;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "SAMEORIGIN",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function jerusalemDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function sanitizeNickname(raw) {
  return String(raw ?? "")
    .replace(/[<>&"'`\\]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20);
}

function pickEnum(val, allowed, fallback) {
  return typeof val === "string" && allowed.has(val) ? val : fallback;
}

function clampFinite(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

export function initDatabase(dbPath) {
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  }
  db.exec(`
CREATE TABLE IF NOT EXISTS daily_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  missions INTEGER NOT NULL DEFAULT 0,
  character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(day, nickname_key)
);
CREATE INDEX IF NOT EXISTS daily_scores_day_points ON daily_scores (day, points DESC);
CREATE TABLE IF NOT EXISTS player_prefs (
  nickname_key TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS presence_sessions (
  session_id TEXT PRIMARY KEY,
  public_id TEXT UNIQUE,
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
CREATE INDEX IF NOT EXISTS presence_sessions_updated ON presence_sessions (updated_at);
`);
  return db;
}

export function createGameActions(db, clock = () => Date.now()) {
  const stmtBoard = db.prepare(
    "SELECT nickname, points, missions, character, vehicle FROM daily_scores WHERE day=? ORDER BY points DESC, updated_at ASC LIMIT ?",
  );
  const stmtExistingScore = db.prepare(
    "SELECT points FROM daily_scores WHERE day=? AND nickname_key=?",
  );
  const stmtUpsertScore = db.prepare(`
    INSERT INTO daily_scores (day, nickname, nickname_key, points, missions, character, vehicle, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day, nickname_key) DO UPDATE SET
      nickname = excluded.nickname,
      points = min(?, daily_scores.points + ?),
      missions = daily_scores.missions + ?,
      character = excluded.character,
      vehicle = excluded.vehicle,
      updated_at = excluded.updated_at
    RETURNING points
  `);
  const stmtAhead = db.prepare(
    "SELECT count(*) AS n FROM daily_scores WHERE day=? AND points>?",
  );
  const stmtGetPrefs = db.prepare(
    "SELECT character, vehicle FROM player_prefs WHERE nickname_key=?",
  );
  const stmtSavePrefs = db.prepare(`
    INSERT INTO player_prefs (nickname_key, nickname, character, vehicle, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(nickname_key) DO UPDATE SET
      nickname = excluded.nickname,
      character = excluded.character,
      vehicle = excluded.vehicle,
      updated_at = excluded.updated_at
  `);
  const stmtPrunePresence = db.prepare(
    "DELETE FROM presence_sessions WHERE updated_at < ?",
  );
  const stmtDeletePresence = db.prepare(
    "DELETE FROM presence_sessions WHERE session_id = ?",
  );
  const stmtClaimedPublic = db.prepare(
    "SELECT session_id FROM presence_sessions WHERE public_id = ?",
  );
  const stmtUpsertPresence = db.prepare(`
    INSERT INTO presence_sessions (session_id, public_id, nickname, character, vehicle, x, z, y, heading, speed, pedal, lean, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      public_id = excluded.public_id,
      nickname = excluded.nickname,
      character = excluded.character,
      vehicle = excluded.vehicle,
      x = excluded.x,
      z = excluded.z,
      y = excluded.y,
      heading = excluded.heading,
      speed = excluded.speed,
      pedal = excluded.pedal,
      lean = excluded.lean,
      updated_at = excluded.updated_at
  `);
  const stmtOtherPresence = db.prepare(
    "SELECT * FROM presence_sessions WHERE session_id <> ? LIMIT 300",
  );
  const stmtCountPresence = db.prepare(
    "SELECT count(*) AS n FROM presence_sessions",
  );

  function loadBoard(day, limit = 20) {
    const rows = stmtBoard.all(day, limit);
    return {
      day,
      entries: rows.map((r, i) => ({
        rank: i + 1,
        nickname: r.nickname,
        points: r.points,
        missions: r.missions,
        character: r.character,
        vehicle: r.vehicle,
      })),
    };
  }

  return {
    getHealth() {
      const now = clock();
      stmtPrunePresence.run(now - PRESENCE_STALE_MS);
      const online = stmtCountPresence.get()?.n ?? 0;
      return { ok: true, day: jerusalemDay(new Date(now)), online };
    },

    getLeaderboard() {
      return loadBoard(jerusalemDay(new Date(clock())));
    },

    submitScore(args) {
      if (!args || typeof args !== "object") {
        throw new HttpError(400, "בקשה לא תקינה");
      }
      const nickname = sanitizeNickname(args.nickname);
      if (nickname.length < 2) {
        throw new HttpError(400, "בחרו כינוי של לפחות 2 תווים");
      }
      if (args.kind !== "mission" && args.kind !== "discovery") {
        throw new HttpError(400, "סוג ניקוד לא תקין");
      }
      if (args.kind === "mission") {
        const mid = Number(args.missionId);
        if (!Number.isInteger(mid) || mid < 0 || mid >= MISSION_COUNT) {
          throw new HttpError(400, "חסר מזהה משימה תקין");
        }
      }
      const cap = args.kind === "mission" ? MAX_MISSION_POINTS : MAX_DISCOVERY_POINTS;
      const points = Number(args.points);
      if (!Number.isInteger(points) || points < 1 || points > cap) {
        throw new HttpError(400, "ניקוד לא תקין");
      }

      const now = clock();
      const day = jerusalemDay(new Date(now));
      const key = nickname.toLowerCase();
      const character = pickEnum(args.character, CHARACTERS, "boy");
      const vehicle = pickEnum(args.vehicle, VEHICLES, "bike");
      const incMissions = args.kind === "mission" ? 1 : 0;
      const initialPoints = Math.min(points, MAX_DAILY_POINTS);

      const prevRow = stmtExistingScore.get(day, key);
      const prevTotal = prevRow?.points ?? 0;
      const updated = stmtUpsertScore.get(
        day,
        nickname,
        key,
        initialPoints,
        incMissions,
        character,
        vehicle,
        now,
        now,
        MAX_DAILY_POINTS,
        points,
        incMissions,
      );

      const total = updated?.points ?? Math.min(MAX_DAILY_POINTS, prevTotal + points);
      const added = Math.max(0, Math.min(points, total - prevTotal));
      const ahead = stmtAhead.get(day, total)?.n ?? 0;
      return {
        ...loadBoard(day),
        nickname,
        total,
        rank: ahead + 1,
        added,
        capped: added < points,
      };
    },

    getPlayerPrefs(args) {
      const nickname = sanitizeNickname(args?.nickname);
      if (nickname.length < 2) {
        return { found: false, character: null, vehicle: null };
      }
      const row = stmtGetPrefs.get(nickname.toLowerCase());
      return row
        ? { found: true, character: row.character, vehicle: row.vehicle }
        : { found: false, character: null, vehicle: null };
    },

    savePlayerPrefs(args) {
      const nickname = sanitizeNickname(args?.nickname);
      if (nickname.length < 2) return { ok: false };
      stmtSavePrefs.run(
        nickname.toLowerCase(),
        nickname,
        pickEnum(args?.character, CHARACTERS, "boy"),
        pickEnum(args?.vehicle, VEHICLES, "bike"),
        clock(),
      );
      return { ok: true };
    },

    syncPresence(args) {
      if (!args || typeof args !== "object") {
        throw new HttpError(400, "בקשה לא תקינה");
      }
      const mode = args.mode;
      if (mode !== "play" && mode !== "watch" && mode !== "leave") {
        throw new HttpError(400, "מצב נוכחות לא תקין");
      }
      const sid = String(args.sessionId || "");
      const pid = String(args.publicId || "");
      if (!ID_RE.test(sid) || !ID_RE.test(pid)) {
        throw new HttpError(400, "session לא תקין");
      }

      const now = clock();
      stmtPrunePresence.run(now - PRESENCE_STALE_MS);

      const x = clampFinite(args.x, -3200, 3800);
      const z = clampFinite(args.z, -3400, 3400);
      const y = clampFinite(args.y, -4, 6);
      const heading = clampFinite(args.heading, -100, 100);
      const speed = clampFinite(args.speed, -35, 35);
      const pedal = clampFinite(args.pedal, -100000, 100000);
      const lean = clampFinite(args.lean, -1.5, 1.5);

      if (mode === "leave") {
        stmtDeletePresence.run(sid);
      } else if (mode === "play") {
        const claimed = stmtClaimedPublic.get(pid);
        if (!claimed || claimed.session_id === sid) {
          stmtUpsertPresence.run(
            sid,
            pid,
            sanitizeNickname(args.nickname) || "רוכב",
            pickEnum(args.character, CHARACTERS, "boy"),
            pickEnum(args.vehicle, VEHICLES, "bike"),
            x,
            z,
            y,
            heading,
            speed,
            pedal,
            lean,
            now,
          );
        }
      }

      const rows = stmtOtherPresence.all(sid);
      const players = rows
        .filter((r) => r.public_id)
        .map((r) => ({
          sessionId: r.public_id,
          nickname: r.nickname,
          character: r.character,
          vehicle: r.vehicle,
          x: r.x,
          z: r.z,
          y: r.y,
          heading: r.heading,
          speed: r.speed,
          pedal: r.pedal,
          lean: r.lean,
          ageMs: Math.max(0, now - r.updated_at),
          dist2: (r.x - x) ** 2 + (r.z - z) ** 2,
        }))
        .sort((a, b) => a.dist2 - b.dist2)
        .slice(0, PRESENCE_MAX_RETURNED)
        .map(({ dist2: _dist2, ...player }) => player);

      return { online: rows.length + (mode === "play" ? 1 : 0), players };
    },
  };
}

async function readJsonBody(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      throw new HttpError(413, "הבקשה גדולה מדי");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "JSON לא תקין");
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

export function createAppServer(options = {}) {
  const dbPath =
    options.dbPath ||
    process.env.DATABASE_PATH ||
    fileURLToPath(new URL("./game.db", import.meta.url));
  const distRoot = resolve(
    options.distDir || fileURLToPath(new URL("../client/dist", import.meta.url)),
  );
  const distPrefix = distRoot.endsWith(sep) ? distRoot : distRoot + sep;
  const db = initDatabase(dbPath);
  const actions = createGameActions(db, options.clock);

  const publicActions = {
    getLeaderboard: actions.getLeaderboard,
    submitScore: actions.submitScore,
    getPlayerPrefs: actions.getPlayerPrefs,
    savePlayerPrefs: actions.savePlayerPrefs,
    syncPresence: actions.syncPresence,
  };

  const server = createServer(async (req, res) => {
    try {
      const rawUrl = req.url || "/";
      const pathname = rawUrl.split("?")[0] || "/";

      if (req.method === "GET" && pathname === "/health") {
        return sendJson(res, 200, actions.getHealth());
      }

      if (req.method === "POST" && pathname === "/actions") {
        const parsed = await readJsonBody(req);
        const actionName = parsed?.action;
        if (typeof actionName !== "string" || !Object.hasOwn(publicActions, actionName)) {
          throw new HttpError(400, "פעולה לא מוכרת");
        }
        const result = publicActions[actionName](parsed.args ?? {});
        return sendJson(res, 200, result);
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        return sendJson(res, 405, { error: "שיטת בקשה לא נתמכת" });
      }

      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        throw new HttpError(400, "כתובת לא תקינה");
      }

      const rel = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
      const targetPath = resolve(distRoot, rel);
      if (targetPath !== distRoot && !targetPath.startsWith(distPrefix)) {
        res.writeHead(403, SECURITY_HEADERS);
        return res.end();
      }

      let file;
      let servedPath = targetPath;
      try {
        file = await readFile(targetPath);
      } catch {
        const ext = extname(targetPath);
        if (rel.startsWith("assets/") || (ext && ext !== ".html")) {
          res.writeHead(404, {
            ...SECURITY_HEADERS,
            "content-type": "text/plain; charset=utf-8",
          });
          return res.end("Not Found");
        }
        servedPath = join(distRoot, "index.html");
        try {
          file = await readFile(servedPath);
        } catch {
          res.writeHead(503, {
            ...SECURITY_HEADERS,
            "content-type": "text/html; charset=utf-8",
          });
          return res.end(
            '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>רוכבים בערד</title><body style="font-family:system-ui;padding:2rem;background:#10202c;color:#f4efe4"><h1>המשחק עדיין לא נבנה</h1><p>הריצו <code>npm run build</code> בתיקיית הפרויקט ורעננו את הדף.</p></body></html>',
          );
        }
      }

      const ext = extname(servedPath).toLowerCase();
      const cacheControl =
        servedPath.includes(`${sep}assets${sep}`) && ext !== ".html"
          ? "public, max-age=31536000, immutable"
          : "no-cache";
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "content-type": MIME[ext] || "application/octet-stream",
        "cache-control": cacheControl,
      });
      res.end(req.method === "HEAD" ? undefined : file);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      const message = e instanceof HttpError ? e.message : "שגיאת שרת פנימית";
      if (status >= 500) console.error("[server]", e);
      sendJson(res, status, { error: message });
    }
  });

  function close() {
    return new Promise((resolveClose) => {
      server.close(() => {
        try {
          db.close();
        } catch {}
        resolveClose();
      });
    });
  }

  return { server, db, actions, close };
}

function lanUrls(port) {
  const urls = [];
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT) || 8080;
  const HOST = process.env.HOST || "0.0.0.0";
  const app = createAppServer();
  app.server.listen(PORT, HOST, () => {
    console.log(`רוכבים בערד רץ על http://localhost:${PORT}`);
    for (const url of lanUrls(PORT)) {
      console.log(`ברשת המקומית: ${url}`);
    }
  });
  const shutdown = () => {
    app.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
