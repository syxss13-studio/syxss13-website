import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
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
const ARTICLE_ROUTES = new Set([
  "/engineering/mixin-ordering-migrations",
  "/engineering/deterministic-runtime-verification",
  "/engineering/evaluation-protocol",
]);
const ORG_ID = "https://syxss13.com/#organization";
const EXPECTED_NAV_CURRENT = {
  "/": null,
  "/engineering": "/engineering",
  "/engineering/mixin-ordering-migrations": "/engineering",
  "/engineering/deterministic-runtime-verification": "/engineering/deterministic-runtime-verification",
  "/engineering/evaluation-protocol": "/engineering",
  "/about": "/about",
};

const get = (path, init = {}) => worker.fetch(new Request(path.startsWith("http") ? path : ORIGIN + path, init));

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

function metaContent(html, attr, key) {
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s+content="([^"]*)"`, "i");
  const m = html.match(re);
  return m ? m[1] : null;
}

const SEC_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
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

    test(path + " sets Open Graph and Twitter meta tags", async () => {
      const body = await (await get(path)).text();
      const title = body.match(/<title>([^<]+)<\/title>/)?.[1];
      const desc = metaContent(body, "name", "description");
      assert.ok(title, "title present");
      assert.ok(desc, "meta description present");
      assert.equal(metaContent(body, "property", "og:site_name"), "Syxss13 Studio");
      assert.equal(metaContent(body, "property", "og:title"), title);
      assert.equal(metaContent(body, "property", "og:description"), desc);
      assert.equal(metaContent(body, "property", "og:type"), ARTICLE_ROUTES.has(path) ? "article" : "website");
      assert.equal(metaContent(body, "property", "og:url"), ORIGIN + path);
      assert.equal(metaContent(body, "name", "twitter:card"), "summary");
      assert.equal(metaContent(body, "name", "twitter:title"), title);
      assert.equal(metaContent(body, "name", "twitter:description"), desc);
    });

    test(path + " emits " + (ARTICLE_ROUTES.has(path) ? "TechArticle" : "WebSite") + " JSON-LD", async () => {
      const body = await (await get(path)).text();
      const nodes = jsonLd(body).flatMap((d) => d["@graph"] ?? [d]);
      if (ARTICLE_ROUTES.has(path)) {
        const article = nodes.find((n) => n["@type"] === "TechArticle");
        assert.ok(article, "TechArticle node in JSON-LD");
        assert.ok(typeof article.headline === "string" && article.headline.length > 0, "TechArticle headline");
        assert.ok(typeof article.description === "string" && article.description.length > 0, "TechArticle description");
        assert.equal(article.url, ORIGIN + path);
        assert.equal(article.mainEntityOfPage, ORIGIN + path);
        assert.equal(article.author?.["@id"], ORG_ID);
        assert.equal(article.publisher?.["@id"], ORG_ID);
        assert.equal(article.inLanguage, "en");
      } else {
        const site = nodes.find((n) => n["@type"] === "WebSite");
        assert.ok(site, "WebSite node in JSON-LD");
        assert.equal(site.name, "Syxss13 Studio");
        assert.equal(site.url, ORIGIN + "/");
        assert.equal(site.publisher?.["@id"], ORG_ID);
      }
    });

    test(path + " meets accessibility and zero-external-asset checks", async () => {
      const body = await (await get(path)).text();

      // Primary nav aria-current="page" state
      const nav = body.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? "";
      const currentLinks = [...nav.matchAll(/<a\b([^>]*\baria-current="page"[^>]*)>/gi)];
      const expectedHref = EXPECTED_NAV_CURRENT[path];
      if (expectedHref === null) {
        assert.equal(currentLinks.length, 0, "home page should not mark a nav link as aria-current=page");
      } else {
        assert.equal(currentLinks.length, 1, "exactly one nav link should have aria-current=page");
        assert.match(currentLinks[0][1], new RegExp(`\\bhref="${expectedHref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
      }

      // Skip link targeting #main
      const skip = body.match(/<a\b[^>]*\bclass="skip"[^>]*\bhref="#main"[^>]*>([^<]+)<\/a>/i);
      assert.ok(skip && skip[1].trim().length > 0, "skip link targeting #main with visible text");
      assert.match(body, /<main\b[^>]*\bid="main"(?=[\s>])/i, "<main id=\"main\"> landmark present");

      // Accessible brand link text
      const brand = body.match(/<a\b[^>]*\bclass="brand"[^>]*>([\s\S]*?)<\/a>/i);
      assert.ok(brand, "brand link present");
      const brandText = brand[1].replace(/<svg[\s\S]*?<\/svg>/gi, "").replace(/<[^>]+>/g, "").trim();
      assert.ok(brandText.length > 0, "brand link has accessible text");

      // Non-decorative SVGs have <title> and valid aria-labelledby references
      for (const m of body.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi)) {
        const [, attrs, inner] = m;
        if (/\baria-hidden="true"/i.test(attrs)) continue;
        const labelledBy = attrs.match(/\baria-labelledby="([^"]+)"/i);
        assert.ok(labelledBy, "non-decorative SVG must set aria-labelledby");
        for (const id of labelledBy[1].trim().split(/\s+/)) {
          assert.match(inner, new RegExp(`\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), `SVG aria-labelledby target #${id} exists`);
        }
        const svgTitle = inner.match(/<title\b[^>]*>([^<]+)<\/title>/i);
        assert.ok(svgTitle && svgTitle[1].trim().length > 0, "non-decorative SVG must include a non-empty <title>");
      }

      // Monotonic heading hierarchy without skipped levels
      const levels = [...body.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
      assert.ok(levels.length >= 1, "at least one heading present");
      assert.equal(levels[0], 1, "first heading should be <h1>");
      for (let i = 1; i < levels.length; i++) {
        assert.ok(levels[i] <= levels[i - 1] + 1, `heading level skipped from h${levels[i - 1]} to h${levels[i]}`);
      }

      // Zero external runtime assets (scripts, stylesheets, images, CSS urls)
      assert.equal(body.match(/<script\b[^>]*\bsrc\s*=\s*["'](?:https?:|\/\/)/i), null, "no external <script src>");
      assert.equal(body.match(/<link\b(?=[^>]*\brel\s*=\s*["']stylesheet["'])(?=[^>]*\bhref\s*=\s*["'](?:https?:|\/\/))/i), null, "no external stylesheet <link>");
      assert.equal(body.match(/<img\b[^>]*\bsrc\s*=\s*["'](?:https?:|\/\/)/i), null, "no external <img src>");
      for (const s of body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
        assert.equal(s[1].match(/url\(\s*["']?(?:https?:|\/\/)/i), null, "no external CSS url()");
      }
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

  test("machine-readable routes set the security headers", async () => {
    for (const p of ["/sitemap.xml", "/robots.txt", "/.well-known/security.txt", "/favicon.svg"]) {
      const r = await get(p);
      for (const [k, v] of Object.entries(SEC_HEADERS)) assert.equal(r.headers.get(k), v, `${p} ${k}`);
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
      for (const [k, v] of Object.entries(SEC_HEADERS)) assert.equal(r.headers.get(k), v, `${path} ${k}`);
    });
  }

  test("non-GET/HEAD methods return 405", async () => {
    const r = await get("/", { method: "POST" });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get("allow"), "GET, HEAD");
    for (const [k, v] of Object.entries(SEC_HEADERS)) assert.equal(r.headers.get(k), v, `405 ${k}`);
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
    try {
      const src = join(ROOT, "src");
      const workerPath = join(src, "worker.js");
      cpSync(src, join(tmp, "src"), { recursive: true, filter: (p) => p !== workerPath });
      execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "ignore" });
      assert.equal(readFileSync(join(tmp, "src", "worker.js"), "utf8"), readFileSync(workerPath, "utf8"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("src/build.py adds SHA-256 script-src hashes to CSP when an inline script is present", (t) => {
    let py;
    for (const c of ["python3", "python"]) {
      try { execFileSync(c, ["--version"], { stdio: "ignore" }); py = c; break; } catch {}
    }
    if (!py) return t.skip("python not available");
    const tmp = mkdtempSync(join(tmpdir(), "syxss13-csp-hash-"));
    try {
      const src = join(ROOT, "src");
      const workerPath = join(src, "worker.js");
      cpSync(src, join(tmp, "src"), { recursive: true, filter: (p) => p !== workerPath });
      const aboutPath = join(tmp, "src", "pages", "about.html");
      const inlineScript = "console.log('ok');";
      const aboutHtml = readFileSync(aboutPath, "utf8") + `\n<script>${inlineScript}</script>\n`;
      writeFileSync(aboutPath, aboutHtml, "utf8");
      execFileSync(py, [join(tmp, "src", "build.py")], { stdio: "ignore" });
      const built = readFileSync(join(tmp, "src", "worker.js"), "utf8");
      const expectedHash = createHash("sha256").update(inlineScript, "utf8").digest("base64");
      assert.ok(built.includes(`script-src 'sha256-${expectedHash}'`), "CSP should include SHA-256 hash for inline script");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("wrangler.toml targets the syxss13-studio worker", () => {
    const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
    assert.match(toml, /^name = "syxss13-studio"$/m);
    assert.match(toml, /^main = "src\/worker\.js"$/m);
    assert.match(toml, /^compatibility_date = "2026-12-01"$/m);
  });
});
