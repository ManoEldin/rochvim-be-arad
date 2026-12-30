import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".git", "dist"]);
const CHECK_EXTS = new Set([".ts", ".tsx", ".mjs", ".js", ".css", ".html", ".md", ".json"]);

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
    } else if ([...CHECK_EXTS].some((ext) => name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe("Muse sync permanent guard & Arad map integrity", () => {
  it("contains zero forbidden persistence, external-host, or platform-API helper terms", () => {
    // Constructed dynamically so this test file itself never embeds banned tokens.
    const bannedTerms = [
      ["local", "Storage"].join(""),
      ["session", "Storage"].join(""),
      ["indexed", "DB"].join(""),
      ["document.", "cookie"].join(""),
      ["fonts.", "google", "apis"].join(""),
      ["fonts.", "g", "static"].join(""),
      ["cdn.", "js", "delivr"].join(""),
      ["un", "pkg.com"].join(""),
      ["cdn", "js.cloudflare"].join(""),
      ["function ", "bl", "ob("].join(""),
    ];

    const files = walkFiles(ROOT).filter(
      (f) => !relative(ROOT, f).startsWith("package-lock.json"),
    );

    const violations = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const lower = content.toLowerCase();
      for (const term of bannedTerms) {
        if (lower.includes(term.toLowerCase())) {
          violations.push(`${relative(ROOT, file)} contains banned pattern`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("loads zero external scripts, stylesheets, or font imports in client code", () => {
    const html = readFileSync(join(ROOT, "client", "index.html"), "utf8");
    const css = readFileSync(join(ROOT, "client", "src", "theme.css"), "utf8");
    assert.doesNotMatch(html, /<(script|link)[^>]+https?:\/\//i);
    assert.doesNotMatch(css, /@import\s+[^;]*https?:\/\//i);
    assert.doesNotMatch(css, /url\(\s*['"]?https?:\/\//i);
  });

  it("preserves Arad OSM dataset metadata and every mission landmark", () => {
    const raw = readFileSync(join(ROOT, "client", "src", "game", "arad-data.ts"), "utf8");
    const jsonStart = raw.indexOf("{");
    assert.ok(jsonStart > 0, "Expected JSON object in arad-data.ts");
    const arad = JSON.parse(raw.slice(jsonStart).replace(/;\s*$/, ""));

    assert.equal(arad.b.length, arad.meta.buildings);
    assert.equal(arad.r.length, arad.meta.roads);
    assert.equal(arad.poi.length, arad.meta.pois);

    const poiNames = new Set(arad.poi.map((p) => p[0]));
    const requiredLandmarks = [
      "קניון ערד",
      "שוק עירוני",
      "ספריה עירונית",
      "איצטדיון עירוני",
      "עיריית ערד",
      "פארק יהושפט",
      "תחנה מרכזית ערד",
      "קאנטרי קלאב ערד",
      "מוזיאון ערד",
      "מצפה חסד",
      "בית ספר חלמיש",
      "מרכז מסחרי צים סנטר",
      "פארק הנשרים",
      "היכל הספורט ערד",
      "פארק צפוני",
      "מצפה מואב",
    ];
    for (const landmark of requiredLandmarks) {
      assert.ok(poiNames.has(landmark), `Missing required mission landmark: ${landmark}`);
    }
  });
});
