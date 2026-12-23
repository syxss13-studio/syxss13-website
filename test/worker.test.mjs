import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, mkdirSync, readdirSync, cpSync, rmSync } from "node:fs";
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
const EXPLORER_ROUTES = new Set([
  "/engineering/deterministic-runtime-verification",
  "/engineering/evaluation-protocol",
]);
function executableScripts(body) {
  return [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type\s*=\s*["']application\/ld\+json["']/i.test(m[1]))
    .map((m) => m[2]);
}
// Every page: theme bootstrap + theme toggle. Articles add the copy/TOC script; explorer pages add their explorer script.
function expectedScriptCount(path) {
  return 2 + (ARTICLE_ROUTES.has(path) ? 1 : 0) + (EXPLORER_ROUTES.has(path) ? 1 : 0);
}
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

const BASE_SEC_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};
// The strict CSP must allow exactly the inline scripts the site serves, by SHA-256 hash,
// and must never fall back to 'unsafe-inline' or 'unsafe-eval' for scripts.
async function expectedCsp() {
  const hashes = [];
  for (const path of [...HTML_ROUTES, "/does-not-exist"]) {
    const body = await (await get(path)).text();
    for (const m of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/type\s*=\s*["']application\/ld\+json["']/i.test(m[1]) || /\bsrc\s*=/i.test(m[1])) continue;
      const h = "'sha256-" + createHash("sha256").update(m[2], "utf8").digest("base64") + "'";
      if (!hashes.includes(h)) hashes.push(h);
    }
  }
  const scriptSrc = hashes.length ? " script-src " + hashes.join(" ") + ";" : "";
  return {
    headers: {
      ...BASE_SEC_HEADERS,
      "content-security-policy": "default-src 'none';" + scriptSrc + " style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
    hashes,
  };
}
let SEC_HEADERS;
let CSP_HASHES;

{
  const csp = await expectedCsp();
  SEC_HEADERS = csp.headers;
  CSP_HASHES = csp.hashes;
}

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

    test(path + " includes accessibility landmarks, skip link, brand label, focus rings, and reduced motion", async () => {
      const body = await (await get(path)).text();
      assert.match(body, /<body>\s*<a class="skip" href="#main">Skip to main content<\/a>/, "skip link first inside <body>");
      assert.equal((body.match(/<main id="main">/g) ?? []).length, 1, "exactly one <main id=\"main\">");
      assert.match(body, /<a class="brand" href="\/" aria-label="Syxss13 Studio — Home">/, "brand link has aria-label");
      assert.ok(body.includes(".skip:focus"), "skip link focus reveal CSS");
      assert.ok(body.includes(":focus-visible"), "focus-visible ring CSS");
      assert.ok(body.includes("prefers-reduced-motion"), "reduced-motion media query");
      assert.ok(body.includes("#main{scroll-margin-top:"), "scroll-margin-top on #main");
      assert.ok(!body.includes(".brand span{display:none}"), "mobile brand span is not display:none");
    });

    test(path + " sets the security headers", async () => {
      const r = await get(path);
      for (const [k, v] of Object.entries(SEC_HEADERS)) assert.equal(r.headers.get(k), v, k);
      const cspHeader = r.headers.get("content-security-policy") ?? "";
      assert.doesNotMatch(cspHeader, /script-src[^;]*'unsafe-(inline|eval)'/, "script-src must not allow unsafe-inline/unsafe-eval");
      assert.doesNotMatch(cspHeader, /'unsafe-eval'/);
      for (const script of executableScripts(await (await get(path)).text())) {
        const h = "'sha256-" + createHash("sha256").update(script, "utf8").digest("base64") + "'";
        assert.ok(CSP_HASHES.includes(h) && cspHeader.includes(h), path + " inline script hash missing from CSP");
      }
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

  test("all 3 article code blocks have language headers and copy controls", async () => {
    const expectedBlocks = {
      "/engineering/mixin-ordering-migrations": ["Java / Mixin"],
      "/engineering/deterministic-runtime-verification": ["Shell", "JSON"],
      "/engineering/evaluation-protocol": [],
    };
    let total = 0;
    for (const [path, langs] of Object.entries(expectedBlocks)) {
      const body = await (await get(path)).text();
      const blocks = [...body.matchAll(/<div class="codeblock">[\s\S]*?<div class="codehead"><span class="lang">([^<]+)<\/span><button type="button" class="copy-btn" hidden>Copy<\/button><\/div>[\s\S]*?<pre>[\s\S]*?<\/pre>[\s\S]*?<\/div>/g)];
      assert.deepEqual(blocks.map((m) => m[1]), langs, path + " code block language headers");
      const preCount = (body.match(/<pre[\s>]/g) ?? []).length;
      const explorerPres = (body.match(/<pre id="ver-trace-json"/g) ?? []).length;
      assert.equal(preCount - explorerPres, langs.length, path + " should have no bare <pre> blocks outside explorers");
      total += blocks.length;
    }
    assert.equal(total, 3);
  });

  test("inline article script is emitted only on article routes and stays under 2 KiB", async () => {
    const articleRoutes = new Set([
      "/engineering/mixin-ordering-migrations",
      "/engineering/deterministic-runtime-verification",
      "/engineering/evaluation-protocol",
    ]);
    for (const path of HTML_ROUTES) {
      const body = await (await get(path)).text();
      const scripts = executableScripts(body);
      const articleScripts = scripts.filter((c) => c.includes(".codeblock"));
      assert.equal(scripts.length, expectedScriptCount(path), path + " inline script count");
      if (articleRoutes.has(path)) {
        assert.equal(articleScripts.length, 1, path + " should emit one inline article script");
        const bytes = Buffer.byteLength(articleScripts[0], "utf8");
        assert.ok(bytes > 0 && bytes < 2048, `${path} inline article script should be < 2048 bytes (got ${bytes})`);
      } else {
        assert.equal(articleScripts.length, 0, path + " should not emit inline article script");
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
      assert.match(body, /<body>\s*<a class="skip" href="#main">Skip to main content<\/a>/, "404 skip link");
      assert.equal((body.match(/<main id="main">/g) ?? []).length, 1, "404 has <main id=\"main\">");
      assert.match(body, /<a class="brand" href="\/" aria-label="Syxss13 Studio — Home">/, "404 brand link has aria-label");
      assert.ok(body.includes(".skip:focus"), "404 skip link focus reveal CSS");
      assert.ok(body.includes(":focus-visible"), "404 focus-visible ring CSS");
      assert.ok(body.includes("prefers-reduced-motion"), "404 reduced-motion media query");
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
  mkdirSync(join(tmp, "src", "scripts"), { recursive: true });
  const src = join(ROOT, "src");
  for (const f of ["build.py", "style.css", "favicon.svg", "worker.js"]) copyFileSync(join(src, f), join(tmp, "src", f));
  for (const f of readdirSync(join(src, "pages"))) copyFileSync(join(src, "pages", f), join(tmp, "src", "pages", f));
  for (const f of readdirSync(join(src, "diagrams"))) copyFileSync(join(src, "diagrams", f), join(tmp, "src", "diagrams", f));
  for (const f of readdirSync(join(src, "scripts"))) copyFileSync(join(src, "scripts", f), join(tmp, "src", "scripts", f));
  return tmp;
}

function findPython() {
  for (const c of ["python3", "python"]) {
    try { execFileSync(c, ["--version"], { stdio: "ignore" }); return c; } catch {}
  }
  return null;
}

describe("interactive explorers", () => {
  const INTERACTIVE = [
    "/engineering/deterministic-runtime-verification",
    "/engineering/evaluation-protocol",
  ];
  const STATIC_ONLY = HTML_ROUTES.filter((p) => !INTERACTIVE.includes(p));

  for (const path of STATIC_ONLY) {
    test(path + " ships only application/ld+json plus the shared theme scripts (no explorer script)", async () => {
      const body = await (await get(path)).text();
      const scripts = [...body.matchAll(/<script\b([^>]*)>/gi)];
      assert.match(scripts[0][1], /type="application\/ld\+json"/i);
      assert.equal(executableScripts(body).length, expectedScriptCount(path), "expected theme (and article) scripts only on " + path);
      assert.ok(!body.includes('class="explorer"'), path + " should not contain explorer markup");
    });
  }

  test("/engineering/deterministic-runtime-verification renders verification explorer with WAI-ARIA and static fallback", async () => {
    const body = await (await get("/engineering/deterministic-runtime-verification")).text();
    const scripts = executableScripts(body);
    assert.equal(scripts.length, expectedScriptCount("/engineering/deterministic-runtime-verification"), "theme scripts, article script and one inline explorer script");
    const explorer = scripts[scripts.length - 1];
    assert.ok(Buffer.byteLength(explorer, "utf8") < 6144, "verification script under 6 KiB");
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
    const scripts = executableScripts(body);
    assert.equal(scripts.length, expectedScriptCount("/engineering/evaluation-protocol"), "theme scripts, article script and one inline explorer script");
    const explorer = scripts[scripts.length - 1];
    assert.ok(Buffer.byteLength(explorer, "utf8") < 6144, "evaluation script under 6 KiB");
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
    const py = findPython();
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
      const csp = built.match(/"content-security-policy": "([^"]*)"/)?.[1] ?? "";
      const scriptSrc = csp.match(/script-src([^;]*)/)?.[1] ?? "";
      assert.ok(scriptSrc.includes(`'sha256-${expectedHash}'`), "CSP should include SHA-256 hash for inline script");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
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

function parseTokens(block) {
  const tokens = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}\n]+)/gi)) {
    tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

function relativeLuminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i, "expected 6-digit hex color, got " + hex);
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("theme tokens and WCAG 2.1 AA contrast", () => {
  const css = readFileSync(join(ROOT, "src", "style.css"), "utf8");
  const homeHtml = readFileSync(join(ROOT, "src", "pages", "home.html"), "utf8");

  const darkMatch = css.match(/:root,html\[data-theme="dark"\]\{([^}]+)\}/);
  const mediaLightMatch = css.match(/@media \(prefers-color-scheme:light\)\{:root:not\(\[data-theme="dark"\]\)\{([^}]+)\}\}/);
  const attrLightMatch = css.match(/html\[data-theme="light"\]\{([^}]+)\}/);

  const CONTRAST_PAIRS = [
    ["--text", "--bg"],
    ["--text", "--panel"],
    ["--text", "--panel2"],
    ["--body-text", "--bg"],
    ["--body-text", "--panel"],
    ["--muted", "--bg"],
    ["--muted", "--panel"],
    ["--muted", "--surface-grad-end"],
    ["--dim", "--bg"],
    ["--dim", "--panel"],
    ["--dim", "--panel2"],
    ["--dim", "--code-bg"],
    ["--accent", "--bg"],
    ["--accent", "--panel"],
    ["--accent2", "--bg"],
    ["--accent2", "--panel"],
    ["--accent2", "--panel2"],
    ["--warn", "--panel"],
    ["--warn", "--code-bg"],
    ["--code-text", "--panel2"],
    ["--code-text", "--code-bg"],
    ["--code-kw", "--code-bg"],
    ["--code-str", "--code-bg"],
    ["--btn-primary-fg", "--text"],
  ];

  test("src/style.css defines dark, media-light, and explicit data-theme token blocks with color-scheme", () => {
    assert.ok(darkMatch, "dark :root token block present");
    assert.ok(mediaLightMatch, "@media (prefers-color-scheme:light) token block present");
    assert.ok(attrLightMatch, 'html[data-theme="light"] token block present');
    assert.match(darkMatch[1], /color-scheme:\s*dark/);
    assert.match(mediaLightMatch[1], /color-scheme:\s*light/);
    assert.match(attrLightMatch[1], /color-scheme:\s*light/);
    assert.deepEqual(parseTokens(mediaLightMatch[1]), parseTokens(attrLightMatch[1]), "media and data-theme light palettes match");
    assert.match(css, /:focus-visible/);
  });

  test("all 24 dark and light text and SVG pairs meet >= 4.5:1 WCAG 2.1 AA contrast", () => {
    const dark = parseTokens(darkMatch[1]);
    const light = parseTokens(attrLightMatch[1]);
    for (const [themeName, tokens] of [["dark", dark], ["light", light]]) {
      for (const [fg, bg] of CONTRAST_PAIRS) {
        assert.ok(tokens[fg], `${themeName} missing token ${fg}`);
        assert.ok(tokens[bg], `${themeName} missing token ${bg}`);
        const ratio = contrastRatio(tokens[fg], tokens[bg]);
        assert.ok(
          ratio >= 4.5,
          `${themeName} ${fg} (${tokens[fg]}) on ${bg} (${tokens[bg]}) has contrast ${ratio.toFixed(2)}:1 (< 4.5:1)`
        );
      }
    }
  });

  test("no legacy #6b7383 or un-tokenized component colors remain in src/style.css or src/pages/home.html", () => {
    assert.ok(!css.toLowerCase().includes("#6b7383"), "src/style.css must not contain #6b7383");
    assert.ok(!homeHtml.toLowerCase().includes("#6b7383"), "src/pages/home.html must not contain #6b7383");
    const svgMatch = readFileSync(join(ROOT, "src", "diagrams", "home-verification-loop.svg"), "utf8").match(/<svg[\s\S]*?<\/svg>/);
    assert.ok(svgMatch, "home verification loop diagram SVG present");
    assert.ok(homeHtml.includes("<!-- @diagram:home-verification-loop.svg -->"), "home.html references the workflow diagram");
    assert.ok(!/(?:fill|stroke)="#[0-9a-f]{3,8}"/i.test(svgMatch[0]), "workflow SVG must use CSS variables instead of hardcoded hex colors");

    const rulesWithoutTokenBlocks = css
      .replace(/:root,html\[data-theme="dark"\]\{[^}]+\}/, "")
      .replace(/@media \(prefers-color-scheme:light\)\{:root:not\(\[data-theme="dark"\]\)\{[^}]+\}\}/, "")
      .replace(/html\[data-theme="light"\]\{[^}]+\}/, "")
      .replace(/(?:-webkit-)?mask-image:[^;}]+/g, "");
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(rulesWithoutTokenBlocks), "component CSS rules must not contain hardcoded hex colors");
    assert.ok(!/rgba?\(/i.test(rulesWithoutTokenBlocks), "component CSS rules must not contain hardcoded rgb/rgba colors");
  });

  test("all HTML routes emit media-aware theme-color, FOUC-free bootstrap, accessible toggle, and < 1 KiB scripts", async () => {
    for (const path of HTML_ROUTES) {
      const body = await (await get(path)).text();
      assert.ok(body.includes('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#08090c">'), path + " dark theme-color");
      assert.ok(body.includes('<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8fafc">'), path + " light theme-color");
      assert.ok(body.includes('fill="var(--logo-bg)" stroke="var(--logo-stroke)"'), path + " tokenized logo");
      assert.match(body, /<button id="theme-toggle"[^>]*type="button"[^>]*hidden[^>]*aria-pressed="false"[^>]*aria-label="[^"]+"/, path + " accessible toggle button");
      const head = body.slice(0, body.indexOf("</head>"));
      assert.match(head, /<script>[\s\S]*localStorage\.getItem\("theme"\)[\s\S]*<\/script>/, path + " head theme bootstrap script");
      const inlineScripts = executableScripts(body);
      assert.equal(inlineScripts.length, expectedScriptCount(path), path + " inline script count");
      const themeScripts = inlineScripts.filter((c) => c.includes("theme"));
      assert.equal(themeScripts.length, 2, path + " has head bootstrap and body toggle inline scripts");
      const totalBytes = Buffer.byteLength(themeScripts.join(""), "utf8");
      assert.ok(totalBytes < 1024, `${path} combined theme scripts (${totalBytes} bytes) must be < 1024 bytes`);
    }
  });
});
