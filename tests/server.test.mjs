import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer, sanitizeNickname } from "../server/index.mjs";

describe("Standalone server & game actions", () => {
  let app;
  let baseUrl;
  let tempDir;
  let fakeNow = Date.UTC(2026, 11, 29, 12, 0, 0);

  async function postAction(action, args = {}) {
    const res = await fetch(`${baseUrl}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
    const data = await res.json();
    return { status: res.status, headers: res.headers, data };
  }

  before(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "arad-test-"));
    mkdirSync(join(tempDir, "assets"), { recursive: true });
    writeFileSync(join(tempDir, "index.html"), "<!doctype html><html><body>OK</body></html>");
    writeFileSync(join(tempDir, "assets", "app.js"), "console.log('ok');");

    app = createAppServer({
      dbPath: ":memory:",
      distDir: tempDir,
      clock: () => fakeNow,
    });

    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const addr = app.server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await app.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("sanitizes unsafe nickname characters and collapses whitespace", () => {
    assert.equal(sanitizeNickname("  <b>איתן</b>   המלך  "), "bאיתן/b המלך");
    assert.equal(sanitizeNickname("a".repeat(40)).length, 20);
  });

  it("returns healthy status on GET /health", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.match(body.day, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(body.online, 0);
  });

  it("validates submitScore inputs and accumulates daily points atomically with caps", async () => {
    const shortNick = await postAction("submitScore", {
      nickname: "א",
      points: 100,
      kind: "discovery",
      character: "boy",
      vehicle: "bike",
    });
    assert.equal(shortNick.status, 400);

    const missingMission = await postAction("submitScore", {
      nickname: "אריאל",
      points: 500,
      kind: "mission",
      character: "kippah",
      vehicle: "bike",
    });
    assert.equal(missingMission.status, 400);

    const invalidKind = await postAction("submitScore", {
      nickname: "אריאל",
      points: 100,
      kind: "cheat",
      character: "kippah",
      vehicle: "bike",
    });
    assert.equal(invalidKind.status, 400);

    const overCap = await postAction("submitScore", {
      nickname: "אריאל",
      points: 500,
      kind: "discovery",
      character: "kippah",
      vehicle: "bike",
    });
    assert.equal(overCap.status, 400);

    const first = await postAction("submitScore", {
      nickname: "שירה",
      points: 1200,
      kind: "mission",
      missionId: 0,
      character: "girl",
      vehicle: "ebike",
    });
    assert.equal(first.status, 200);
    assert.equal(first.data.total, 1200);
    assert.equal(first.data.added, 1200);
    assert.equal(first.data.rank, 1);
    assert.equal(first.data.capped, false);

    const second = await postAction("submitScore", {
      nickname: "שירה",
      points: 200,
      kind: "discovery",
      character: "girl",
      vehicle: "ebike",
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.total, 1400);
    assert.equal(second.data.entries[0].missions, 1);

    const rival = await postAction("submitScore", {
      nickname: "יוני",
      points: 1600,
      kind: "mission",
      missionId: 2,
      character: "yoni",
      vehicle: "scooter",
    });
    assert.equal(rival.status, 200);
    assert.equal(rival.data.rank, 1);

    const board = await postAction("getLeaderboard");
    assert.equal(board.status, 200);
    assert.deepEqual(
      board.data.entries.map((e) => [e.nickname, e.points, e.rank]),
      [
        ["יוני", 1600, 1],
        ["שירה", 1400, 2],
      ],
    );
  });

  it("saves and restores player preferences case-insensitively with enum fallback", async () => {
    const empty = await postAction("getPlayerPrefs", { nickname: "Dana" });
    assert.equal(empty.data.found, false);

    const saved = await postAction("savePlayerPrefs", {
      nickname: "Dana",
      character: "trex",
      vehicle: "escooter",
    });
    assert.equal(saved.data.ok, true);

    const loaded = await postAction("getPlayerPrefs", { nickname: "dana" });
    assert.deepEqual(loaded.data, {
      found: true,
      character: "trex",
      vehicle: "escooter",
    });

    await postAction("savePlayerPrefs", {
      nickname: "FallbackUser",
      character: "invalid_char",
      vehicle: "invalid_veh",
    });
    const fallbackLoaded = await postAction("getPlayerPrefs", { nickname: "fallbackuser" });
    assert.deepEqual(fallbackLoaded.data, {
      found: true,
      character: "boy",
      vehicle: "bike",
    });
  });

  it("manages live presence, prevents publicId spoofing, and expires stale riders", async () => {
    const p1 = await postAction("syncPresence", {
      sessionId: "sess-alpha-1111",
      publicId: "pub-alpha-1111",
      mode: "play",
      nickname: "שלמה",
      character: "boy",
      vehicle: "bike",
      x: 100,
      z: 200,
      y: 0,
      heading: 0.5,
      speed: 8,
      pedal: 1.2,
      lean: 0.1,
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.data.online, 1);
    assert.equal(p1.data.players.length, 0);

    // Attempt to hijack p1's publicId from a different sessionId
    await postAction("syncPresence", {
      sessionId: "sess-hijack-9999",
      publicId: "pub-alpha-1111",
      mode: "play",
      nickname: "מתחזה",
      character: "teen",
      vehicle: "roller",
      x: 0,
      z: 0,
      y: 0,
      heading: 0,
      speed: 0,
      pedal: 0,
      lean: 0,
    });

    const p2 = await postAction("syncPresence", {
      sessionId: "sess-beta-2222",
      publicId: "pub-beta-2222",
      mode: "play",
      nickname: "איתן",
      character: "teen",
      vehicle: "skateboard",
      x: 110,
      z: 210,
      y: 0,
      heading: 0.1,
      speed: 5,
      pedal: 0.4,
      lean: 0,
    });
    assert.equal(p2.data.online, 2);
    assert.equal(p2.data.players.length, 1);
    assert.equal(p2.data.players[0].sessionId, "pub-alpha-1111");
    assert.equal(p2.data.players[0].nickname, "שלמה");

    // Advance virtual clock past 12s staleness threshold
    fakeNow += 15_000;
    const watchAfterExpiry = await postAction("syncPresence", {
      sessionId: "sess-watch-3333",
      publicId: "pub-watch-3333",
      mode: "watch",
      nickname: "צופה",
      character: "boy",
      vehicle: "bike",
      x: 0,
      z: 0,
      y: 0,
      heading: 0,
      speed: 0,
      pedal: 0,
      lean: 0,
    });
    assert.equal(watchAfterExpiry.data.online, 0);
    assert.equal(watchAfterExpiry.data.players.length, 0);
  });

  it("enforces HTTP security: body limits, 404 on missing assets, and SPA fallback", async () => {
    const huge = await fetch(`${baseUrl}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "getLeaderboard", args: { pad: "x".repeat(20_000) } }),
    });
    assert.equal(huge.status, 413);

    const badJson = await fetch(`${baseUrl}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    assert.equal(badJson.status, 400);

    const assetOk = await fetch(`${baseUrl}/assets/app.js`);
    assert.equal(assetOk.status, 200);
    assert.match(assetOk.headers.get("content-type"), /text\/javascript/);
    assert.match(assetOk.headers.get("cache-control"), /immutable/);

    const missingAsset = await fetch(`${baseUrl}/assets/does-not-exist.js`);
    assert.equal(missingAsset.status, 404);

    const spaRoute = await fetch(`${baseUrl}/some/client/route`);
    assert.equal(spaRoute.status, 200);
    assert.match(spaRoute.headers.get("content-type"), /text\/html/);
  });
});
