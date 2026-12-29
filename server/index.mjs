// Standalone server for רוכבים בערד — no Muse needed.
// Serves the built client (client/dist) and the five game actions
// (leaderboard, score, prefs, live presence) over POST /actions,
// backed by a local SQLite file (game.db). Requires Node 22+.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const PORT = process.env.PORT || 8080;
const db = new DatabaseSync(fileURLToPath(new URL("./game.db", import.meta.url)));
db.exec(`
CREATE TABLE IF NOT EXISTS daily_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL, points INTEGER NOT NULL DEFAULT 0,
  missions INTEGER NOT NULL DEFAULT 0, character TEXT NOT NULL DEFAULT 'boy',
  vehicle TEXT NOT NULL DEFAULT 'bike', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(day, nickname_key));
CREATE TABLE IF NOT EXISTS player_prefs (
  nickname_key TEXT PRIMARY KEY, nickname TEXT NOT NULL,
  character TEXT NOT NULL DEFAULT 'boy', vehicle TEXT NOT NULL DEFAULT 'bike',
  updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS presence_sessions (
  session_id TEXT PRIMARY KEY, public_id TEXT UNIQUE, nickname TEXT NOT NULL,
  character TEXT NOT NULL DEFAULT 'boy', vehicle TEXT NOT NULL DEFAULT 'bike',
  x REAL NOT NULL DEFAULT 0, z REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
  heading REAL NOT NULL DEFAULT 0, speed REAL NOT NULL DEFAULT 0,
  pedal REAL NOT NULL DEFAULT 0, lean REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
`);

const CHARACTERS = ["boy","girl","kippah","teen","grandma","yoni","shay","trex"];
const VEHICLES = ["bike","ebike","scooter","escooter","skateboard","roller"];
const MAX_MISSION = 1700, MAX_DISCOVERY = 250, MAX_DAILY = 30000, STALE_MS = 12000;

const jerusalemDay = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jerusalem",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const sanitize = (raw) => String(raw ?? "").replace(/[<>&"'`\\]/g,"").replace(/[\u0000-\u001f\u007f]/g,"").replace(/\s+/g," ").trim().slice(0,20);
const pick = (v, list, dflt) => list.includes(v) ? v : dflt;

function loadBoard(day, limit = 20) {
  const rows = db.prepare("SELECT * FROM daily_scores WHERE day=? ORDER BY points DESC, updated_at ASC LIMIT ?").all(day, limit);
  return { day, entries: rows.map((r,i)=>({rank:i+1,nickname:r.nickname,points:r.points,missions:r.missions,character:r.character,vehicle:r.vehicle})) };
}

const actions = {
  getLeaderboard: () => loadBoard(jerusalemDay()),
  submitScore(args) {
    const nickname = sanitize(args.nickname);
    if (nickname.length < 2) throw new Error("בחרו כינוי של לפחות 2 תווים");
    const cap = args.kind === "mission" ? MAX_MISSION : MAX_DISCOVERY;
    const points = Math.floor(Number(args.points));
    if (!(points >= 1 && points <= cap)) throw new Error("ניקוד לא תקין");
    const day = jerusalemDay(), key = nickname.toLowerCase(), now = Date.now();
    const row = db.prepare("SELECT * FROM daily_scores WHERE day=? AND nickname_key=?").get(day, key);
    const current = row?.points ?? 0;
    const added = Math.max(0, Math.min(points, MAX_DAILY - current));
    const character = pick(args.character, CHARACTERS, "boy"), vehicle = pick(args.vehicle, VEHICLES, "bike");
    if (row) db.prepare("UPDATE daily_scores SET nickname=?,points=?,missions=missions+?,character=?,vehicle=?,updated_at=? WHERE id=?")
      .run(nickname, current+added, args.kind==="mission"?1:0, character, vehicle, now, row.id);
    else db.prepare("INSERT INTO daily_scores(day,nickname,nickname_key,points,missions,character,vehicle,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(day, nickname, key, added, args.kind==="mission"?1:0, character, vehicle, now, now);
    const total = current + added;
    const ahead = db.prepare("SELECT count(*) n FROM daily_scores WHERE day=? AND points>?").get(day, total).n;
    return { ...loadBoard(day), nickname, total, rank: ahead+1, added, capped: added < points };
  },
  getPlayerPrefs(args) {
    const nickname = sanitize(args.nickname);
    if (nickname.length < 2) return { found:false, character:null, vehicle:null };
    const row = db.prepare("SELECT * FROM player_prefs WHERE nickname_key=?").get(nickname.toLowerCase());
    return row ? { found:true, character:row.character, vehicle:row.vehicle } : { found:false, character:null, vehicle:null };
  },
  savePlayerPrefs(args) {
    const nickname = sanitize(args.nickname);
    if (nickname.length < 2) return { ok:false };
    db.prepare(`INSERT INTO player_prefs(nickname_key,nickname,character,vehicle,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(nickname_key) DO UPDATE SET nickname=excluded.nickname,character=excluded.character,vehicle=excluded.vehicle,updated_at=excluded.updated_at`)
      .run(nickname.toLowerCase(), nickname, pick(args.character,CHARACTERS,"boy"), pick(args.vehicle,VEHICLES,"bike"), Date.now());
    return { ok:true };
  },
  syncPresence(args) {
    const now = Date.now();
    db.prepare("DELETE FROM presence_sessions WHERE updated_at < ?").run(now - STALE_MS);
    const sid = String(args.sessionId||""), pid = String(args.publicId||"");
    if (!/^[A-Za-z0-9-]{8,64}$/.test(sid) || !/^[A-Za-z0-9-]{8,64}$/.test(pid)) throw new Error("session לא תקין");
    if (args.mode === "leave") db.prepare("DELETE FROM presence_sessions WHERE session_id=?").run(sid);
    else if (args.mode === "play") {
      const claimed = db.prepare("SELECT session_id FROM presence_sessions WHERE public_id=?").get(pid);
      if (!claimed || claimed.session_id === sid) {
        const num = (v,min,max)=>Math.min(max,Math.max(min,Number(v)||0));
        db.prepare(`INSERT INTO presence_sessions(session_id,public_id,nickname,character,vehicle,x,z,y,heading,speed,pedal,lean,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET public_id=excluded.public_id,nickname=excluded.nickname,
          character=excluded.character,vehicle=excluded.vehicle,x=excluded.x,z=excluded.z,y=excluded.y,heading=excluded.heading,
          speed=excluded.speed,pedal=excluded.pedal,lean=excluded.lean,updated_at=excluded.updated_at`)
          .run(sid, pid, sanitize(args.nickname)||"רוכב", pick(args.character,CHARACTERS,"boy"), pick(args.vehicle,VEHICLES,"bike"),
            num(args.x,-3200,3800), num(args.z,-3400,3400), num(args.y,-4,6), num(args.heading,-100,100),
            num(args.speed,-35,35), num(args.pedal,-100000,100000), num(args.lean,-1.5,1.5), now);
      }
    }
    const rows = db.prepare("SELECT * FROM presence_sessions WHERE session_id<>? LIMIT 300").all(sid);
    const players = rows.filter(r=>r.public_id).map(r=>({
      sessionId:r.public_id, nickname:r.nickname, character:r.character, vehicle:r.vehicle,
      x:r.x, z:r.z, y:r.y, heading:r.heading, speed:r.speed, pedal:r.pedal, lean:r.lean,
      ageMs:Math.max(0,now-r.updated_at), d:(r.x-args.x)**2+(r.z-args.z)**2,
    })).sort((a,b)=>a.d-b.d).slice(0,40).map(({d,...p})=>p);
    return { online: rows.length + (args.mode==="play"?1:0), players };
  },
};

const MIME = {".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".json":"application/json",".webp":"image/webp",".png":"image/png",".svg":"image/svg+xml"};
const dist = fileURLToPath(new URL("../client/dist/", import.meta.url));

createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/actions") {
      let body = ""; for await (const c of req) body += c;
      const { action, args } = JSON.parse(body || "{}");
      if (!actions[action]) throw new Error("פעולה לא מוכרת");
      res.writeHead(200, {"content-type":"application/json"});
      return res.end(JSON.stringify(actions[action](args || {})));
    }
    const path = normalize(join(dist, req.url === "/" ? "index.html" : decodeURIComponent(req.url.split("?")[0])));
    if (!path.startsWith(dist)) { res.writeHead(403); return res.end(); }
    const file = await readFile(path).catch(() => readFile(join(dist, "index.html")));
    res.writeHead(200, {"content-type": MIME[extname(path)] || "text/html; charset=utf-8"});
    res.end(file);
  } catch (e) {
    res.writeHead(400, {"content-type":"application/json"});
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}).listen(PORT, () => console.log(`רוכבים בערד רץ על http://localhost:${PORT}`));
