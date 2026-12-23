import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, copyFileSync, mkdirSync, readdirSync } from "node:fs";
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

describe("interactive explorers", () => {
  const INTERACTIVE = [
    "/engineering/deterministic-runtime-verification",
    "/engineering/evaluation-protocol",
  ];
  const STATIC_ONLY = HTML_ROUTES.filter((p) => !INTERACTIVE.includes(p));

  for (const path of STATIC_ONLY) {
    test(path + " ships only application/ld+json and zero executable <script> tags", async () => {
      const body = await (await get(path)).text();
      const scripts = [...body.matchAll(/<script\b([^>]*)>/gi)];
      assert.equal(scripts.length, 1, "expected only JSON-LD script on " + path);
      assert.match(scripts[0][1], /type="application\/ld\+json"/i);
    });
  }

  test("/engineering/deterministic-runtime-verification renders verification explorer with WAI-ARIA and static fallback", async () => {
    const body = await (await get("/engineering/deterministic-runtime-verification")).text();
    const scripts = [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 2, "JSON-LD plus one inline explorer script");
    assert.ok(Buffer.byteLength(scripts[1][2], "utf8") < 6144, "verification script under 6 KiB");
    for (const token of [
      'id="verification-explorer"',
      'role="tablist"',
      'role="tab"',
      'role="tabpanel"',
      'aria-selected="true"',
      'aria-controls="ver-stage-panel"',
      'data-preset="clean_boot"',
      'data-preset="mixin_injection_failure"',
      'data-preset="reconnect_after_save"',
      'data-stage="build"',
      'data-stage="boot"',
      'data-stage="scenario"',
      'data-stage="assertions"',
      'data-stage="trace"',
      "client_server_state_equal",
      "1. Build &amp; static gate",
    ]) {
      assert.ok(body.includes(token), "missing expected markup: " + token);
    }
  });

  test("/engineering/evaluation-protocol renders diff & metric explorers with WAI-ARIA and static fallback", async () => {
    const body = await (await get("/engineering/evaluation-protocol")).text();
    const scripts = [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 2, "JSON-LD plus one inline explorer script");
    assert.ok(Buffer.byteLength(scripts[1][2], "utf8") < 6144, "evaluation script under 6 KiB");
    for (const token of [
      'id="eval-metric-explorer"',
      'id="eval-diff-explorer"',
      'role="tablist"',
      'role="tab"',
      'role="tabpanel"',
      'aria-selected="true"',
      'aria-controls="eval-metric-panel"',
      'aria-controls="eval-diff-panel"',
      'data-view="baseline"',
      'data-view="candidate"',
      'data-view="diff"',
      'id="sb-n"',
      'id="sb-c"',
      'id="sb-k"',
      "pipeline.json",
      "pipeline.candidate.json",
      "bb9114a",
      "3.13.5",
      "54",
    ]) {
      assert.ok(body.includes(token), "missing expected markup: " + token);
    }
  });
});

describe("build", () => {
  test("src/build.py regenerates the committed src/worker.js byte-for-byte", (t) => {
    let py;
    for (const c of ["python3", "python"]) {
      try { execFileSync(c, ["--version"], { stdio: "ignore" }); py = c; break; } catch {}
    }
    if (!py) return t.skip("python not available");
    const tmp = mkdtempSync(join(tmpdir(), "syxss13-build-"));
    mkdirSync(join(tmp, "src", "pages"), { recursive: true });
    mkdirSync(join(tmp, "src", "scripts"), { recursive: true });
    const src = join(ROOT, "src");
    for (const f of ["build.py", "style.css", "favicon.svg", "worker.js"]) copyFileSync(join(src, f), join(tmp, "src", f));
    for (const f of readdirSync(join(src, "pages"))) copyFileSync(join(src, "pages", f), join(tmp, "src", "pages", f));
    for (const f of readdirSync(join(src, "scripts"))) copyFileSync(join(src, "scripts", f), join(tmp, "src", "scripts", f));
    execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "ignore" });
    assert.equal(readFileSync(join(tmp, "src", "worker.js"), "utf8"), readFileSync(join(src, "worker.js"), "utf8"));
  });

  test("each client script in src/scripts/ stays under 6 KiB uncompressed", () => {
    const dir = join(ROOT, "src", "scripts");
    const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
    assert.ok(files.length >= 2, "expected explorer scripts");
    for (const f of files) {
      const bytes = readFileSync(join(dir, f)).length;
      assert.ok(bytes < 6144, `${f} is ${bytes} bytes (budget: < 6144)`);
    }
  });

  test("wrangler.toml targets the syxss13-studio worker", () => {
    const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
    assert.match(toml, /^name = "syxss13-studio"$/m);
    assert.match(toml, /^main = "src\/worker\.js"$/m);
    assert.match(toml, /^compatibility_date = "2026-12-01"$/m);
  });
});
