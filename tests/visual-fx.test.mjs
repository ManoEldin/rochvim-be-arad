import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ENHANCED_SKY_FRAG,
  TIME_MOODS,
  TIME_MOOD_ORDER,
  createHeadlightRig,
  createLampHalos,
  createParticleSystem,
  createSelectStage,
  createUpgradedBeacon,
  getVehicleStats,
  nextTimeMood,
} from "../client/src/game/visual-fx.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("Visual FX & Time-of-Day atmosphere module", () => {
  it("cycles cleanly through all four time-of-day moods in order and wraps around", () => {
    assert.deepEqual([...TIME_MOOD_ORDER], ["morning", "golden", "sunset", "night"]);
    assert.equal(nextTimeMood("morning"), "golden");
    assert.equal(nextTimeMood("golden"), "sunset");
    assert.equal(nextTimeMood("sunset"), "night");
    assert.equal(nextTimeMood("night"), "morning");
  });

  it("defines valid normalized lighting, fog, grading, and sky presets for every mood", () => {
    for (const id of TIME_MOOD_ORDER) {
      const m = TIME_MOODS[id];
      assert.equal(m.id, id);
      assert.ok(m.label.length > 0);
      assert.ok(m.emoji.length > 0);
      assert.equal(m.sunDir.length, 3);
      assert.ok(m.sunIntensity > 0);
      assert.ok(m.exposure > 0.5 && m.exposure < 2);
      assert.ok(m.bloomHigh >= m.bloomMed);
      assert.ok(m.headlightPower >= 0 && m.headlightPower <= 1);
      assert.ok(m.windowGlow >= 0);
      assert.ok(m.sky.starVis >= 0 && m.sky.starVis <= 1);
    }
    // Daytime moods must keep headlights & night windows off; night enables both
    assert.equal(TIME_MOODS.morning.windowGlow, 0);
    assert.equal(TIME_MOODS.golden.windowGlow, 0);
    assert.equal(TIME_MOODS.golden.headlightPower, 0);
    assert.ok(TIME_MOODS.sunset.windowGlow > 0);
    assert.ok(TIME_MOODS.night.windowGlow > TIME_MOODS.sunset.windowGlow);
    assert.equal(TIME_MOODS.night.headlightPower, 1);
    assert.equal(TIME_MOODS.night.sky.starVis, 1);
  });

  it("computes clamped 12-100 vehicle stat bars accurately across boundary specs", () => {
    const ebike = getVehicleStats({
      max: 20.833,
      boost: 22,
      accel: 11,
      turn: 1.45,
      offroad: 8.5,
    });
    assert.equal(ebike.length, 4);
    assert.equal(ebike[0].value, 100);
    assert.equal(ebike[0].text, "75 קמ״ש");
    assert.equal(ebike[1].value, 100);
    assert.equal(ebike[1].text, "חשמלית");

    const zeroEdge = getVehicleStats({
      max: 0,
      boost: 0,
      accel: 0,
      turn: 0,
      offroad: 0,
    });
    for (const bar of zeroEdge) {
      assert.ok(bar.value >= 12 && bar.value <= 100, `Unexpected stat bar value: ${bar.value}`);
    }
  });

  it("declares all required sky uniforms in ENHANCED_SKY_FRAG", () => {
    for (const uniform of [
      "sunDir",
      "uTime",
      "uZenith",
      "uMid",
      "uLow",
      "uHorizon",
      "uSunColor",
      "uCloudDark",
      "uCloudBright",
      "uSunGlow",
      "uStarVis",
    ]) {
      assert.ok(
        ENHANCED_SKY_FRAG.includes(uniform),
        `Sky shader missing expected uniform: ${uniform}`,
      );
    }
  });

  it("runs beacon, showcase stage, and particle system lifecycles cleanly without NaN or leaks", () => {
    const beacon = createUpgradedBeacon();
    beacon.update(1000, 0.016);
    beacon.update(2500, 0.016);
    beacon.dispose();

    const stage = createSelectStage();
    stage.update(10, -20, 0, 1000, false);
    assert.equal(stage.group.visible, false);
    stage.update(10, -20, 0, 2000, true);
    assert.equal(stage.group.visible, true);
    assert.equal(stage.group.position.x, 10);
    assert.equal(stage.group.position.z, -20);
    // Showcase disc must sit above road asphalt (y=0.11) and lane markings (y=0.135)
    const disc = stage.group.children.find((c) => c.type === "Mesh");
    assert.ok(disc && disc.position.y >= 0.14, `Expected showcase disc above road markings, got ${disc?.position.y}`);
    stage.dispose();

    const fx = createParticleSystem();
    fx.emitLanding(0, 0, 0, "dirt");
    fx.emitCelebration(5, 1, -3, 25);
    // Non-positive and NaN dt values must not corrupt particle buffers or throw
    fx.update(0, {
      x: 5,
      y: 0,
      z: -3,
      heading: 0.4,
      speed: 18,
      surface: "dirt",
      boosting: true,
      braking: false,
      air: false,
      camX: 0,
      camY: 2.5,
      camZ: 0,
      quality: "high",
      moteColor: [1, 0.9, 0.6],
    });
    fx.update(Number.NaN, {
      x: 5,
      y: 0,
      z: -3,
      heading: 0.4,
      speed: 18,
      surface: "dirt",
      boosting: true,
      braking: false,
      air: false,
      camX: 0,
      camY: 2.5,
      camZ: 0,
      quality: "high",
      moteColor: [1, 0.9, 0.6],
    });
    fx.update(0.016, {
      x: 5,
      y: 0,
      z: -3,
      heading: 0.4,
      speed: 18,
      surface: "dirt",
      boosting: true,
      braking: false,
      air: false,
      camX: 0,
      camY: 2.5,
      camZ: 0,
      quality: "high",
      moteColor: [1, 0.9, 0.6],
    });
    assert.equal(fx.group.visible, true);

    // Sunken stadium particles (y = -3) must stay inside the bowl rather than snapping up to +0.05
    const stadiumFx = createParticleSystem();
    stadiumFx.emitLanding(-115, -3, 355, "grass");
    stadiumFx.emitCelebration(-115, -3, 355, 12);
    stadiumFx.update(0.016, {
      x: -115,
      y: -3,
      z: 355,
      heading: 0,
      speed: 0,
      surface: "sidewalk",
      boosting: false,
      braking: false,
      air: false,
      camX: -115,
      camY: -0.5,
      camZ: 360,
      quality: "high",
      moteColor: [1, 0.9, 0.6],
    });
    const ptsObj = stadiumFx.group.children.find((c) => c.type === "Points");
    const posArr = ptsObj?.geometry?.getAttribute("position")?.array;
    assert.ok(posArr && posArr.length >= 28 * 3);
    for (let i = 0; i < 28; i++) {
      assert.ok(
        posArr[i * 3 + 1] < 0,
        `Expected sunken stadium particle ${i} to remain below y=0, got ${posArr[i * 3 + 1]}`,
      );
    }
    stadiumFx.dispose();

    // Low quality cleanly hides & clears particles without throwing
    fx.update(0.016, {
      x: 5,
      y: 0,
      z: -3,
      heading: 0.4,
      speed: 18,
      surface: "road",
      boosting: true,
      braking: true,
      air: false,
      camX: 0,
      camY: 2.5,
      camZ: 0,
      quality: "low",
      moteColor: [1, 0.9, 0.6],
    });
    assert.equal(fx.group.visible, false);
    fx.dispose();
  });

  it("handles lamp halos, road pools, teleport refresh, and vehicle headlight mounts safely", () => {
    // Stub minimal document.createElement('canvas') for Node unit test
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext() {
            return null;
          },
        };
      },
    };
    try {
      const halos = createLampHalos([]);
      halos.update(0, 0, 0.8, "high", 0.5);
      assert.equal(halos.group.visible, false);
      halos.dispose();

      const halosWithSpots = createLampHalos([
        [10, 10, 0],
        [500, 500, 0],
        [2, -3, 0],
      ]);
      halosWithSpots.update(0, 0, 0.85, "high", 0.016);
      assert.equal(halosWithSpots.group.visible, true);
      const visibleSprites = halosWithSpots.group.children.filter(
        (c) => c.type === "Sprite" && c.visible,
      );
      const visiblePools = halosWithSpots.group.children.filter(
        (c) => c.type === "Mesh" && c.visible,
      );
      assert.equal(visibleSprites.length, 2);
      assert.equal(visiblePools.length, 2);
      assert.ok(Math.abs(visibleSprites[0].position.y - 6.34) < 0.01);
      assert.ok(visiblePools[0].position.y >= 0.14);

      // Teleporting far away must refresh immediately without waiting for the 0.35s cooldown
      halosWithSpots.update(500, 500, 0.85, "high", 0.016);
      const afterTeleport = halosWithSpots.group.children.filter(
        (c) => c.type === "Sprite" && c.visible,
      );
      assert.equal(afterTeleport.length, 1);
      assert.equal(afterTeleport[0].position.x, 500);

      halosWithSpots.update(500, 500, 0, "high", 0.016);
      assert.equal(halosWithSpots.group.visible, false);
      halosWithSpots.dispose();

      const rig = createHeadlightRig();
      rig.setMount({ x: 0.575, y: 0.68, z: 0, flareScale: 0.36, showCone: true });
      rig.setPower(0, "high");
      assert.equal(rig.group.visible, false);
      rig.setPower(1.5, "high", false);
      assert.equal(rig.group.visible, true);
      const coneMesh = rig.group.children.find((c) => c.type === "Mesh");
      assert.equal(coneMesh?.visible, true);
      // Showcase mode hides the volumetric cone while keeping the headlight rig active
      rig.setPower(1, "high", true);
      assert.equal(coneMesh?.visible, false);
      // Vehicles without a physical front lamp suppress the cone even while riding
      rig.setMount({ x: 0.2, y: 1.3, z: 0, flareScale: 0.18, showCone: false });
      rig.setPower(1, "high", false);
      assert.equal(coneMesh?.visible, false);
      const flareSprite = rig.group.children.find((c) => c.type === "Sprite");
      assert.equal(flareSprite?.visible, true);
      // Rollerblades (flareScale: 0) must hide the floating lens flare sprite at night in riding and select modes
      rig.setMount({ x: 0.2, y: 1.28, z: 0, flareScale: 0, showCone: false });
      rig.setPower(1, "high", false);
      assert.equal(coneMesh?.visible, false);
      assert.equal(flareSprite?.visible, false);
      rig.setPower(1, "high", true);
      assert.equal(flareSprite?.visible, false);
      rig.setPower(-1, "low");
      assert.equal(rig.group.visible, false);
      rig.dispose();
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("guards engine and theme regressions: boolean boostOn, closest-side ring mask, aspect-correct stars", () => {
    const engineSrc = readFileSync(join(ROOT, "client", "src", "game", "engine.ts"), "utf8");
    const themeSrc = readFileSync(join(ROOT, "client", "src", "theme.css"), "utf8");

    // boostOn passed to classList.toggle must always be strictly boolean (never undefined)
    assert.match(engineSrc, /var boostOn=!frozen&&Boolean\(/);
    // Street lamp halos must use rotated luminaire head offsets (+1.78m), not pole bases
    assert.match(engineSrc, /Math\.cos\(ang\)\*1\.78/);
    // Fallback circular progress mask must use closest-side to preserve exact ring thickness
    assert.match(themeSrc, /radial-gradient\(\s*closest-side,/);
    // Vendor progress pseudo-elements must not be combined into one selector list
    assert.doesNotMatch(themeSrc, /::-webkit-progress-bar,\s*progress\.speedRing::-webkit-progress-value/);
    // Sky starfield must compensate longitude cells by cos(lat) so stars stay circular
    assert.match(ENHANCED_SKY_FRAG, /cos\(lat\)/);
    // bakeSkyEnvironment must retain and dispose the PMREM WebGLRenderTarget (not only .texture)
    assert.match(engineSrc, /var nextRt=pmrem\.fromScene\(envScene,0\.04\);[\s\S]*if\(prevRt\)prevRt\.dispose\(\);/);
    assert.match(engineSrc, /if\(envRt\)\{envRt\.dispose\(\);envRt=null;envTex=null\}/);
    // Select mode must anchor rider, showcase camera, and selectStage to stadiumGroundY
    assert.match(engineSrc, /groundBaseY=stadiumGroundY\(player\.x,player\.z\);/);
    assert.match(engineSrc, /bike\.position\.set\(player\.x,groundBaseY\+0\.14,player\.z\);/);
    assert.match(engineSrc, /selectStage\.update\(player\.x,player\.z,groundBaseY,now,mode==="select"\)/);
    // finishMission must reset surfaceTag text and boost class immediately
    assert.match(engineSrc, /stagDone\.textContent=[\s\S]*stagDone\.classList\.remove\("boost"\)/);
  });
});
