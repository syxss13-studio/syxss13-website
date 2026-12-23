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

  test("no HTML route contains inline style attributes", async () => {
    for (const path of HTML_ROUTES) {
      const body = await (await get(path)).text();
      assert.doesNotMatch(body, /\sstyle\s*=/i, path + " should not contain inline style attributes");
    }
  });

  test("3-card note grids use .notes-3 while 2-card #open-source keeps .notes", async () => {
    const home = await (await get("/")).text();
    const notesSection = home.match(/<section id="notes">[\s\S]*?<\/section>/);
    assert.ok(notesSection, "#notes section present on /");
    assert.match(notesSection[0], /class="notes notes-3"/);
    const ossSection = home.match(/<section id="open-source">[\s\S]*?<\/section>/);
    assert.ok(ossSection, "#open-source section present on /");
    assert.match(ossSection[0], /class="notes"/);
    assert.doesNotMatch(ossSection[0], /notes-3/);

    const eng = await (await get("/engineering")).text();
    assert.match(eng, /class="notes notes-3"/);
  });

  test("evaluation-protocol TOC includes #source and all 8 sections", async () => {
    const body = await (await get("/engineering/evaluation-protocol")).text();
    const toc = body.match(/<aside class="toc"[\s\S]*?<\/aside>/);
    assert.ok(toc, "TOC present on /engineering/evaluation-protocol");
    const links = [...toc[0].matchAll(/href="(#[^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(links, ["#problem", "#tasks", "#gates", "#metrics", "#baseline", "#feedback", "#limits", "#source"]);
  });

  test("all 22 article h2 headings expose clickable permalink anchors", async () => {
    const expectedCounts = {
      "/engineering/mixin-ordering-migrations": 6,
      "/engineering/deterministic-runtime-verification": 8,
      "/engineering/evaluation-protocol": 8,
    };
    let total = 0;
    for (const [path, expected] of Object.entries(expectedCounts)) {
      const body = await (await get(path)).text();
      const headings = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)];
      assert.equal(headings.length, expected, path + " h2 count");
      for (const [, id, inner] of headings) {
        assert.match(inner, new RegExp(`<a class="anchor" href="#${id}"[^>]*>#</a>`), `${path} #${id} permalink anchor`);
      }
      total += headings.length;
    }
    assert.equal(total, 22);
  });

  test("all 4 article code blocks have language headers and copy controls", async () => {
    const expectedBlocks = {
      "/engineering/mixin-ordering-migrations": ["Java / Mixin"],
      "/engineering/deterministic-runtime-verification": ["Shell", "JSON"],
      "/engineering/evaluation-protocol": ["Pipeline"],
    };
    let total = 0;
    for (const [path, langs] of Object.entries(expectedBlocks)) {
      const body = await (await get(path)).text();
      const blocks = [...body.matchAll(/<div class="codeblock">[\s\S]*?<div class="codehead"><span class="lang">([^<]+)<\/span><button type="button" class="copy-btn" hidden>Copy<\/button><\/div>[\s\S]*?<pre>[\s\S]*?<\/pre>[\s\S]*?<\/div>/g)];
      assert.deepEqual(blocks.map((m) => m[1]), langs, path + " code block language headers");
      const preCount = (body.match(/<pre[\s>]/g) ?? []).length;
      assert.equal(preCount, langs.length, path + " should have no bare <pre> blocks");
      total += blocks.length;
    }
    assert.equal(total, 4);
  });

  test("inline article script is emitted only on article routes and stays under 2 KiB", async () => {
    const articleRoutes = new Set([
      "/engineering/mixin-ordering-migrations",
      "/engineering/deterministic-runtime-verification",
      "/engineering/evaluation-protocol",
    ]);
    for (const path of HTML_ROUTES) {
      const body = await (await get(path)).text();
      const scripts = [...body.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      if (articleRoutes.has(path)) {
        assert.equal(scripts.length, 1, path + " should emit one inline script");
        const bytes = Buffer.byteLength(scripts[0][1], "utf8");
        assert.ok(bytes > 0 && bytes < 2048, `${path} inline script should be < 2048 bytes (got ${bytes})`);
      } else {
        assert.equal(scripts.length, 0, path + " should not emit inline article script");
      }
    }
  });

  test("CSS defines >= 80px h2 scroll-margin-top and >= 4.5:1 pre .c contrast on #0b0d12", () => {
    const css = readFileSync(join(ROOT, "src", "style.css"), "utf8");
    const smt = css.match(/article\.post h2\{[^}]*scroll-margin-top:\s*(\d+)px/);
    assert.ok(smt && Number(smt[1]) >= 80, "article.post h2 scroll-margin-top >= 80px");

    const commentVar = css.match(/--code-comment:\s*(#[0-9a-fA-F]{6})/);
    assert.ok(commentVar, "--code-comment hex color defined");
    assert.match(css, /pre \.c\{color:var\(--code-comment\)\}/);
    const lum = (hex) => {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    const l1 = lum(commentVar[1]);
    const l2 = lum("#0b0d12");
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    assert.ok(ratio >= 4.5, `pre .c contrast ratio should be >= 4.5 (got ${ratio.toFixed(2)})`);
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

describe("build", () => {
  test("src/build.py regenerates the committed src/worker.js byte-for-byte", (t) => {
    let py;
    for (const c of ["python3", "python"]) {
      try { execFileSync(c, ["--version"], { stdio: "ignore" }); py = c; break; } catch {}
    }
    if (!py) return t.skip("python not available");
    const tmp = mkdtempSync(join(tmpdir(), "syxss13-build-"));
    mkdirSync(join(tmp, "src", "pages"), { recursive: true });
    const src = join(ROOT, "src");
    for (const f of ["build.py", "style.css", "favicon.svg", "worker.js"]) copyFileSync(join(src, f), join(tmp, "src", f));
    for (const f of readdirSync(join(src, "pages"))) copyFileSync(join(src, "pages", f), join(tmp, "src", "pages", f));
    execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "ignore" });
    assert.equal(readFileSync(join(tmp, "src", "worker.js"), "utf8"), readFileSync(join(src, "worker.js"), "utf8"));
  });

  test("wrangler.toml targets the syxss13-studio worker", () => {
    const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
    assert.match(toml, /^name = "syxss13-studio"$/m);
    assert.match(toml, /^main = "src\/worker\.js"$/m);
    assert.match(toml, /^compatibility_date = "2026-12-01"$/m);
  });
});
