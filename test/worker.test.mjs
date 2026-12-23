import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://syxss13.com";
const ORG_GH = "https://github.com/syxss13-studio";
const HARNESS_GH = "https://github.com/syxss13-studio/runtime-verify-harness";
const EMAIL = "founder@syxss13.com";

const HTML_ROUTES = [
  "/",
  "/engineering",
  "/engineering/mixin-ordering-migrations",
  "/engineering/deterministic-runtime-verification",
  "/engineering/evaluation-protocol",
  "/about",
];
const HARNESS_LINKED = HTML_ROUTES.filter((p) => p !== "/engineering/mixin-ordering-migrations");

const get = (path, init = {}) => worker.fetch(new Request(path.startsWith("http") ? path : ORIGIN + path, init));

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

const SEC_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

describe("HTML pages", () => {
  for (const path of HTML_ROUTES) {
    test(path + " returns 200 text/html with a complete document", async () => {
      const r = await get(path);
      assert.equal(r.status, 200);
      assert.match(r.headers.get("content-type") ?? "", /^text\/html;\s*charset=utf-8$/i);
      const body = await r.text();
      assert.ok(body.length > 1000, "body should be non-trivial");
      assert.match(body, /^<!doctype html>/i);
      assert.match(body, /<html lang="[a-z-]+">/i);
      assert.match(body, /<\/html>\s*$/i);
      assert.equal((body.match(/<title>[^<]+<\/title>/g) ?? []).length, 1, "exactly one non-empty <title>");
      assert.equal((body.match(/<meta name="description" content="[^"]+">/g) ?? []).length, 1, "exactly one meta description");
      const canon = body.match(/<link rel="canonical" href="([^"]+)">/);
      assert.ok(canon, "canonical link present");
      assert.equal(canon[1], ORIGIN + path);
      assert.equal((body.match(/<h1[ >]/g) ?? []).length, 1, "exactly one <h1>");
    });

    test(path + " sets the security headers", async () => {
      const r = await get(path);
      for (const [k, v] of Object.entries(SEC_HEADERS)) assert.equal(r.headers.get(k), v, k);
    });

    test(path + " links to the studio GitHub and contact email, with JSON-LD sameAs", async () => {
      const body = await (await get(path)).text();
      assert.ok(body.includes('href="' + ORG_GH + '"'), "studio GitHub link");
      assert.ok(body.includes(EMAIL), "contact email");
      const ld = jsonLd(body);
      assert.ok(ld.length >= 1, "JSON-LD present and valid JSON");
      const nodes = ld.flatMap((d) => d["@graph"] ?? [d]);
      const org = nodes.find((n) => n["@type"] === "Organization");
      assert.ok(org, "Organization node in JSON-LD");
      assert.deepEqual(org.sameAs, [ORG_GH]);
    });
  }

  for (const path of HARNESS_LINKED) {
    test(path + " links to the runtime-verify-harness repository", async () => {
      const body = await (await get(path)).text();
      assert.ok(body.includes(HARNESS_GH));
    });
  }

  test("HEAD requests return headers without a body", async () => {
    for (const path of HTML_ROUTES) {
      const r = await get(path, { method: "HEAD" });
      assert.equal(r.status, 200, path);
      assert.equal(await r.text(), "");
    }
  });

  test("internal links on every page resolve to a known route", async () => {
    const known = new Set([...HTML_ROUTES, "/sitemap.xml", "/robots.txt", "/favicon.svg", "/.well-known/security.txt"]);
    for (const path of HTML_ROUTES) {
      const body = await (await get(path)).text();
      for (const m of body.matchAll(/href="(\/[^"#?]*)[^"]*"/g)) {
        assert.ok(known.has(m[1]), path + " links to unknown internal path " + m[1]);
      }
    }
  });
});

describe("machine-readable routes", () => {
  test("/sitemap.xml is valid-looking XML listing every HTML route", async () => {
    const r = await get("/sitemap.xml");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /^(application|text)\/xml/);
    const body = await r.text();
    assert.match(body, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(body, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.match(body, /<\/urlset>\s*$/);
    const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    assert.deepEqual(locs, HTML_ROUTES.map((p) => ORIGIN + p).sort());
  });

  test("/robots.txt allows crawling and points to the sitemap", async () => {
    const r = await get("/robots.txt");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /^text\/plain/);
    const body = await r.text();
    assert.match(body, /User-agent: \*/);
    assert.match(body, /Allow: \//);
    assert.ok(body.includes("Sitemap: " + ORIGIN + "/sitemap.xml"));
  });

  test("/.well-known/security.txt has Contact and Expires fields", async () => {
    const r = await get("/.well-known/security.txt");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /^text\/plain/);
    const body = await r.text();
    assert.ok(body.includes("Contact: mailto:" + EMAIL));
    const exp = body.match(/^Expires: (.+)$/m);
    assert.ok(exp, "Expires field");
    assert.ok(Date.parse(exp[1]) > Date.now(), "security.txt not expired");
  });

  test("/favicon.svg (and /favicon.ico) serve the SVG icon", async () => {
    for (const p of ["/favicon.svg", "/favicon.ico"]) {
      const r = await get(p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get("content-type"), "image/svg+xml");
      const body = await r.text();
      assert.match(body, /^<svg[\s>]/);
      assert.match(body, /<\/svg>\s*$/);
    }
  });
});

describe("canonical 301 redirects", () => {
  const cases = [
    ["http://syxss13.com/", "https://syxss13.com/"],
    ["http://syxss13.com/engineering?x=1", "https://syxss13.com/engineering?x=1"],
    ["https://www.syxss13.com/", "https://syxss13.com/"],
    ["https://www.syxss13.com/about", "https://syxss13.com/about"],
    ["/about/", "https://syxss13.com/about"],
    ["/engineering/evaluation-protocol/", "https://syxss13.com/engineering/evaluation-protocol"],
    ["/index.html", "https://syxss13.com/"],
    ["/contact", "https://syxss13.com/about"],
  ];
  for (const [from, to] of cases) {
    test(from + " -> " + to, async () => {
      const r = await get(from, { redirect: "manual" });
      assert.equal(r.status, 301);
      assert.equal(r.headers.get("location"), to);
    });
  }

  test("http://www.syxss13.com reaches https://syxss13.com within two 301 hops", async () => {
    // The Worker normalises the host before the scheme, so http://www takes two hops.
    let url = "http://www.syxss13.com/engineering";
    let hops = 0;
    while (hops < 3) {
      const r = await get(url, { redirect: "manual" });
      if (r.status !== 301) break;
      url = r.headers.get("location");
      hops++;
    }
    assert.equal(url, "https://syxss13.com/engineering");
    assert.equal((await get(url)).status, 200);
    assert.ok(hops >= 1 && hops <= 2, "hops: " + hops);
  });
});

describe("errors", () => {
  for (const path of ["/does-not-exist", "/engineering/nope", "/about/extra"]) {
    test(path + " returns 404 HTML", async () => {
      const r = await get(path);
      assert.equal(r.status, 404);
      assert.match(r.headers.get("content-type") ?? "", /^text\/html/);
      const body = await r.text();
      assert.match(body, /Page not found/);
    });
  }

  test("non-GET/HEAD methods return 405", async () => {
    const r = await get("/", { method: "POST" });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get("allow"), "GET, HEAD");
  });
});

describe("diagrams", () => {
  const DIAGRAM_ROUTES = [
    "/",
    "/engineering/mixin-ordering-migrations",
    "/engineering/deterministic-runtime-verification",
    "/engineering/evaluation-protocol",
  ];

  test("all four target routes render accessible, token-themed inline SVG diagrams", async () => {
    const seenIds = new Set();
    for (const path of DIAGRAM_ROUTES) {
      const body = await (await get(path)).text();
      assert.doesNotMatch(body, /<!--\s*@diagram:/, path + " should not have unexpanded diagram placeholders");
      const matches = [...body.matchAll(/<div class="diagram">([\s\S]*?)<\/div>/g)];
      assert.ok(matches.length >= 1, path + " should include at least one .diagram container");
      for (const m of matches) {
        const svg = m[1];
        assert.match(svg, /^<svg\b[^>]*>/, path + " diagram must contain an inline <svg>");
        assert.match(svg, /\bviewBox="[^"]+"/, path + " diagram must have a viewBox");
        assert.match(svg, /\brole="img"/, path + " diagram must have role=\"img\"");
        assert.match(svg, /\baria-labelledby="[^"]+"/, path + " diagram must have aria-labelledby");
        assert.match(svg, /<title\b[^>]*>[^<]+<\/title>/, path + " diagram must have a non-empty <title>");
        assert.match(svg, /<desc\b[^>]*>[^<]+<\/desc>/, path + " diagram must have a non-empty <desc>");
        assert.doesNotMatch(svg, /#6b7383/i, path + " diagram must not use low-contrast #6b7383");
        assert.doesNotMatch(svg, /#[0-9a-fA-F]{3,6}\b/, path + " diagram must use CSS custom properties instead of hardcoded hex colors");
        for (const idMatch of svg.matchAll(/\bid="([^"]+)"/g)) {
          assert.ok(!seenIds.has(idMatch[1]), "duplicate SVG internal id across diagrams: " + idMatch[1]);
          seenIds.add(idMatch[1]);
        }
      }
      assert.doesNotMatch(body, /min-width:\s*760px/, path + " CSS must not force min-width:760px on diagrams");
      assert.match(body, /\.dg-sub\{[^}]*fill:var\(--muted\)/, path + " CSS must style diagram subtitles with --muted");
    }
  });

  test("evaluation protocol replaces the 1-line pre gate sequence with a 4-gate SVG marking static_check as proposed and showing regression-set check", async () => {
    const body = await (await get("/engineering/evaluation-protocol")).text();
    assert.doesNotMatch(body, /<pre>build -&gt; static_check -&gt; boot_smoke -&gt; invariant_suite<\/pre>/);
    const diagram = body.match(/<div class="diagram">([\s\S]*?)<\/div>/)?.[1] ?? "";
    assert.match(diagram, /build/);
    assert.match(diagram, /static_check/);
    assert.match(diagram, /proposed/i);
    assert.match(diagram, /boot_smoke/);
    assert.match(diagram, /invariant_suite/);
    assert.match(diagram, /regression-set/i);
  });
});

function stageBuildDir() {
  const tmp = mkdtempSync(join(tmpdir(), "syxss13-build-"));
  mkdirSync(join(tmp, "src", "pages"), { recursive: true });
  mkdirSync(join(tmp, "src", "diagrams"), { recursive: true });
  const src = join(ROOT, "src");
  for (const f of ["build.py", "style.css", "favicon.svg", "worker.js"]) copyFileSync(join(src, f), join(tmp, "src", f));
  for (const f of readdirSync(join(src, "pages"))) copyFileSync(join(src, "pages", f), join(tmp, "src", "pages", f));
  for (const f of readdirSync(join(src, "diagrams"))) copyFileSync(join(src, "diagrams", f), join(tmp, "src", "diagrams", f));
  return tmp;
}

function findPython() {
  for (const c of ["python3", "python"]) {
    try { execFileSync(c, ["--version"], { stdio: "ignore" }); return c; } catch {}
  }
  return null;
}

describe("build", () => {
  test("src/build.py regenerates the committed src/worker.js byte-for-byte", (t) => {
    const py = findPython();
    if (!py) return t.skip("python not available");
    const tmp = stageBuildDir();
    const src = join(ROOT, "src");
    execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "ignore" });
    assert.equal(readFileSync(join(tmp, "src", "worker.js"), "utf8"), readFileSync(join(src, "worker.js"), "utf8"));
  });

  test("src/build.py fails fast on missing or invalid diagram SVGs", (t) => {
    const py = findPython();
    if (!py) return t.skip("python not available");
    const cases = [
      ["missing file", (tmp) => {
        const home = join(tmp, "src", "pages", "home.html");
        writeFileSync(home, readFileSync(home, "utf8").replace("home-verification-loop.svg", "does-not-exist.svg"));
      }, /Missing diagram/],
      ["missing viewBox", (tmp) => {
        const svg = join(tmp, "src", "diagrams", "home-verification-loop.svg");
        writeFileSync(svg, '<svg role="img"><title>T</title><desc>D</desc></svg>');
      }, /viewBox/],
      ["missing role=img", (tmp) => {
        const svg = join(tmp, "src", "diagrams", "home-verification-loop.svg");
        writeFileSync(svg, '<svg viewBox="0 0 10 10"><title>T</title><desc>D</desc></svg>');
      }, /role="img"/],
      ["missing title", (tmp) => {
        const svg = join(tmp, "src", "diagrams", "home-verification-loop.svg");
        writeFileSync(svg, '<svg viewBox="0 0 10 10" role="img"><desc>D</desc></svg>');
      }, /<title>/],
      ["missing desc", (tmp) => {
        const svg = join(tmp, "src", "diagrams", "home-verification-loop.svg");
        writeFileSync(svg, '<svg viewBox="0 0 10 10" role="img"><title>T</title></svg>');
      }, /<desc>/],
    ];
    for (const [label, mutate, expectedErr] of cases) {
      const tmp = stageBuildDir();
      mutate(tmp);
      assert.throws(
        () => execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "pipe" }),
        (err) => {
          assert.match(String(err.stderr ?? err.message), expectedErr, label);
          return true;
        },
        label
      );
    }
  });

  test("wrangler.toml targets the syxss13-studio worker", () => {
    const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
    assert.match(toml, /^name = "syxss13-studio"$/m);
    assert.match(toml, /^main = "src\/worker\.js"$/m);
    assert.match(toml, /^compatibility_date = "2026-12-01"$/m);
  });
});
