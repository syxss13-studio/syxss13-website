import base64, hashlib, json, os, re
import xml.etree.ElementTree as ET
os.chdir(os.path.dirname(os.path.abspath(__file__)))
rd = lambda f: open(f, encoding="utf8").read()
DIAGRAM_RE = re.compile(r"<!--\s*@diagram:([^\s]+)\s*-->")

def load_diagram(name, page_file):
    if "/" in name or "\\" in name or ".." in name or not name.endswith(".svg"):
        raise ValueError(f"Invalid diagram reference '{name}' in {page_file}")
    path = os.path.join("diagrams", name)
    if not os.path.isfile(path):
        raise FileNotFoundError(f"Missing diagram '{path}' referenced by {page_file}")
    svg = rd(path).strip()
    try:
        root = ET.fromstring(svg)
    except ET.ParseError as err:
        raise ValueError(f"Invalid XML in diagram '{path}': {err}") from err
    if root.tag.rsplit("}", 1)[-1] != "svg":
        raise ValueError(f"Diagram '{path}' root element must be <svg>")
    if not (root.get("viewBox") or "").strip():
        raise ValueError(f"Diagram '{path}' is missing a non-empty viewBox attribute")
    if root.get("role") != "img":
        raise ValueError(f"Diagram '{path}' must set role=\"img\"")
    titles = [el for el in root.iter() if el.tag.rsplit("}", 1)[-1] == "title" and (el.text or "").strip()]
    descs = [el for el in root.iter() if el.tag.rsplit("}", 1)[-1] == "desc" and (el.text or "").strip()]
    if not titles:
        raise ValueError(f"Diagram '{path}' is missing a non-empty <title> element")
    if not descs:
        raise ValueError(f"Diagram '{path}' is missing a non-empty <desc> element")
    return svg

def load_page(page_file):
    return DIAGRAM_RE.sub(lambda m: load_diagram(m.group(1), page_file), rd(page_file))
css, fav = rd("style.css"), rd("favicon.svg")
LOGO = '<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="var(--logo-bg)" stroke="var(--logo-stroke)"/><path d="M10 11.5 5.5 16l4.5 4.5M22 11.5 26.5 16 22 20.5M18.5 9l-5 14" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
THEME_INIT = '(function(){try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t);}catch(e){}})();'
THEME_TOGGLE = '(function(){var b=document.getElementById("theme-toggle");if(!b)return;var r=document.documentElement,m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)");function cur(){var t=r.getAttribute("data-theme");return t==="light"||t==="dark"?t:(m&&m.matches?"light":"dark");}function sync(){var l=cur()==="light";b.setAttribute("aria-pressed",String(l));b.setAttribute("aria-label",l?"Switch to dark theme":"Switch to light theme");b.textContent=l?"Dark":"Light";}b.hidden=false;sync();b.addEventListener("click",function(){var n=cur()==="light"?"dark":"light";r.setAttribute("data-theme",n);try{localStorage.setItem("theme",n);}catch(e){}sync();});if(m&&m.addEventListener)m.addEventListener("change",function(){if(!r.getAttribute("data-theme"))sync();});})();'
ARTICLE_JS = '(()=>{const l=document.createElement("div");l.className="sr-only";l.setAttribute("aria-live","polite");document.body.appendChild(l);if(navigator.clipboard&&navigator.clipboard.writeText){document.querySelectorAll(".codeblock").forEach(b=>{const btn=b.querySelector(".copy-btn"),pre=b.querySelector("pre");if(!btn||!pre)return;btn.hidden=false;let t;btn.addEventListener("click",()=>{navigator.clipboard.writeText(pre.textContent||"").then(()=>{clearTimeout(t);btn.textContent="Copied";btn.dataset.copied="1";l.textContent="Code copied to clipboard";t=setTimeout(()=>{btn.textContent="Copy";delete btn.dataset.copied;l.textContent=""},2000)}).catch(()=>{l.textContent="Copy failed"})})})}const a=[...document.querySelectorAll(\'.toc a[href^="#"]\')];if(!a.length)return;const m=new Map(),h=[];a.forEach(x=>{const id=x.getAttribute("href").slice(1),el=document.getElementById(id);if(el){m.set(id,x);h.push(el)}});if(!h.length)return;let c="";const s=id=>{if(!id||id===c||!m.has(id))return;c=id;a.forEach(x=>x.removeAttribute("aria-current"));m.get(id).setAttribute("aria-current","location")};const atEnd=()=>scrollY+innerHeight>=document.documentElement.scrollHeight-64;const initHash=location.hash.slice(1);let skip=!!initHash&&m.has(initHash);s(skip?initHash:h[0].id);if("IntersectionObserver"in window){const v=new Set(),io=new IntersectionObserver(es=>{es.forEach(e=>e.isIntersecting?v.add(e.target):v.delete(e.target));if(skip){skip=false;return}if(atEnd()){s(h[h.length-1].id);return}const f=h.find(el=>v.has(el));if(f)s(f.id)},{rootMargin:"-80px 0px -65% 0px",threshold:0});h.forEach(el=>io.observe(el))}addEventListener("hashchange",()=>s(location.hash.slice(1)));addEventListener("scroll",()=>{if(atEnd())s(h[h.length-1].id);else if(scrollY<40)s(h[0].id)},{passive:true})})();'
ORG = {"@type": "Organization", "@id": "https://syxss13.com/#organization", "name": "Syxss13 Studio", "url": "https://syxss13.com", "email": "mailto:founder@syxss13.com", "logo": "https://syxss13.com/favicon.svg", "founder": {"@type": "Person", "name": "Roland Richards"}, "sameAs": ["https://github.com/syxss13-studio"], "description": "Independent engineering studio focused on game-systems and modding backend engineering, cross-version runtime compatibility, long-horizon debugging, and deterministic verification."}
pages = {
  "/": dict(file="pages/home.html", nav="", title="Syxss13 Studio — Game Systems & Modding Backend Engineering", desc="Syxss13 Studio is an independent engineering studio focused on game-mod backend systems, cross-version runtime compatibility, long-horizon debugging, and deterministic verification in Java (Forge) and Lua."),
  "/engineering": dict(file="pages/engineering.html", nav="eng", title="Engineering Notes — Syxss13 Studio", desc="Technical notes from Syxss13 Studio on debugging indirect failures in cross-version game-mod migrations and designing deterministic verification loops for game runtime patches."),
  "/engineering/mixin-ordering-migrations": dict(file="pages/mixin-ordering-migrations.html", nav="eng", article=True, title="Debugging Indirect Failures in Cross-Version Game-Mod Migrations — Syxss13 Studio", desc="Mixin injection ordering, event-bus priority collisions, loader API drift across major game releases, and why naive single-step patches cause cascading regressions in game-mod backends."),
  "/engineering/deterministic-runtime-verification": dict(file="pages/deterministic-runtime-verification.html", nav="eng", article=True, script="scripts/verification-explorer.js", title="Designing Deterministic Headless Verification Loops for Game Runtime Patches — Syxss13 Studio", desc="Compile gates, headless dedicated-server smoke boots, scripted tick and packet invariant assertions, and structured crash and desync trace capture for evaluating autonomous debugging."),
  "/engineering/evaluation-protocol": dict(file="pages/evaluation-protocol.html", nav="eng", article=True, script="scripts/evaluation-explorer.js", title="Evaluation Protocol for Autonomous Multi-Step Debugging on Game-Runtime Backends — Syxss13 Studio", desc="A proposed evaluation protocol for autonomous multi-step debugging on Java (Forge) and Lua game-runtime backends: task classes, a four-gate verification sequence, and metric definitions."),
  "/about": dict(file="pages/about.html", nav="about", title="About & Contact — Syxss13 Studio", desc="Syxss13 Studio is an independent studio founded by Roland Richards, focused on Java/Forge and Lua game-runtime engineering and open to research collaborations on autonomous debugging and verification."),
}
def esc(s): return s.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")
def layout(path, p, body):
    url = "https://syxss13.com" + path
    if p.get("article"):
        ld = {"@context": "https://schema.org", "@graph": [ORG, {"@type": "TechArticle", "headline": p["title"].split(" — ")[0], "description": p["desc"], "url": url, "mainEntityOfPage": url, "author": {"@id": ORG["@id"]}, "publisher": {"@id": ORG["@id"]}, "inLanguage": "en"}]}
    else:
        ld = {"@context": "https://schema.org", "@graph": [ORG, {"@type": "WebSite", "name": "Syxss13 Studio", "url": "https://syxss13.com/", "publisher": {"@id": ORG["@id"]}}]}
    eng_cur = ' aria-current="page"' if p["nav"] == "eng" and path != "/engineering/deterministic-runtime-verification" else ""
    ver_cur = ' aria-current="page"' if path == "/engineering/deterministic-runtime-verification" else ""
    ab_cur = ' aria-current="page"' if p["nav"] == "about" else ""
    ogtype = "article" if p.get("article") else "website"
    script = f"\n<script>{ARTICLE_JS}</script>" if p.get("article") else ""
    script_tag = f"\n<script>{rd(p['script'])}</script>" if p.get("script") else ""
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(p["title"])}</title>
<meta name="description" content="{esc(p["desc"])}">
<link rel="canonical" href="{url}">
<meta property="og:site_name" content="Syxss13 Studio">
<meta property="og:title" content="{esc(p["title"])}">
<meta property="og:description" content="{esc(p["desc"])}">
<meta property="og:type" content="{ogtype}">
<meta property="og:url" content="{url}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="{esc(p["title"])}">
<meta name="twitter:description" content="{esc(p["desc"])}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#08090c">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8fafc">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
<script>{THEME_INIT}</script>
<style>{css}</style>
</head>
<body>
<a class="skip" href="#main">Skip to main content</a>
<header class="site"><div class="wrap"><nav aria-label="Primary">
<a class="brand" href="/" aria-label="Syxss13 Studio — Home">{LOGO}<span>Syxss13 Studio</span></a>
<div class="nav-group">
<ul>
<li><a href="/engineering"{eng_cur}>Engineering</a></li>
<li><a href="/engineering/deterministic-runtime-verification"{ver_cur}>Verification</a></li>
<li><a href="/about"{ab_cur}>Contact</a></li>
<li><a href="https://github.com/syxss13-studio" target="_blank" rel="noopener">GitHub</a></li>
</ul>
<button id="theme-toggle" class="theme-toggle" type="button" hidden aria-pressed="false" aria-label="Switch to light theme">Light</button>
</div>
</nav></div></header>
{body}
<footer><div class="wrap"><span>© 2026 Syxss13 Studio · Independent game-systems &amp; modding backend engineering</span><span><a href="/engineering">Engineering</a> · <a href="/about">About</a> · <a href="https://github.com/syxss13-studio" target="_blank" rel="noopener">GitHub</a> · <a href="mailto:founder@syxss13.com">founder@syxss13.com</a></span></div></footer>{script}{script_tag}
<script>{THEME_TOGGLE}</script>
</body>
</html>
'''
out = {path: layout(path, p, load_page(p["file"])) for path, p in pages.items()}
nf = layout("/404", dict(nav="", title="Page not found — Syxss13 Studio", desc="The requested page does not exist."), '<main id="main"><div class="page-head"><div class="wrap"><div class="kicker">404</div><h1>Page not found</h1><p class="lead">That page does not exist. Try the <a href="/">home page</a> or the <a href="/engineering">engineering notes</a>.</p></div></div></main>')
def build_csp(html_docs):
    hashes, seen = [], set()
    for doc in html_docs:
        for m in re.finditer(r"<script(?P<attrs>[^>]*)>(?P<content>[\s\S]*?)</script>", doc, re.IGNORECASE):
            attrs = m.group("attrs")
            if re.search(r'\btype\s*=\s*["\']application/ld\+json["\']', attrs, re.IGNORECASE) or re.search(r"\bsrc\s*=", attrs, re.IGNORECASE):
                continue
            token = "'sha256-" + base64.b64encode(hashlib.sha256(m.group("content").encode("utf8")).digest()).decode("ascii") + "'"
            if token not in seen:
                seen.add(token)
                hashes.append(token)
    directives = [
        "default-src 'none'",
        "style-src 'unsafe-inline'",
        "img-src 'self' data:",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ]
    if hashes:
        directives.insert(1, "script-src " + " ".join(hashes))
    return "; ".join(directives)
csp = build_csp([*out.values(), nf])
sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(f"  <url><loc>https://syxss13.com{p}</loc><lastmod>2026-12-23</lastmod></url>" for p in pages) + "\n</urlset>\n"
security = "Contact: mailto:founder@syxss13.com\nExpires: 2027-12-23T00:00:00.000Z\nPreferred-Languages: en\nCanonical: https://syxss13.com/.well-known/security.txt\n"
J = lambda o: json.dumps(o, ensure_ascii=False)
worker = r'''const PAGES = __PAGES__;
const NOT_FOUND = __NF__;
const FAVICON = __FAV__;
const SITEMAP = __SM__;
const SECURITY_TXT = __SEC__;
const SEC = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": __CSP__
};
function html(body, status, head) {
  return new Response(head ? null : body, { status, headers: { ...SEC, "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname === "www.syxss13.com") {
      url.hostname = "syxss13.com";
      return Response.redirect(url.toString(), 301);
    }
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: { ...SEC, allow: "GET, HEAD" } });
    }
    const head = request.method === "HEAD";
    const p = url.pathname;
    if (p === "/index.html") return Response.redirect("https://syxss13.com/" + url.search, 301);
    if (p.length > 1 && p.endsWith("/")) return Response.redirect("https://syxss13.com" + p.replace(/\/+$/, "") + url.search, 301);
    if (p === "/contact") return Response.redirect("https://syxss13.com/about", 301);
    if (Object.prototype.hasOwnProperty.call(PAGES, p)) return html(PAGES[p], 200, head);
    if (p === "/favicon.svg" || p === "/favicon.ico") {
      return new Response(head ? null : FAVICON, { headers: { ...SEC, "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    }
    if (p === "/robots.txt") {
      return new Response(head ? null : "User-agent: *\nAllow: /\nSitemap: https://syxss13.com/sitemap.xml\n", { headers: { ...SEC, "content-type": "text/plain; charset=utf-8" } });
    }
    if (p === "/sitemap.xml") {
      return new Response(head ? null : SITEMAP, { headers: { ...SEC, "content-type": "application/xml; charset=utf-8" } });
    }
    if (p === "/.well-known/security.txt" || p === "/security.txt") {
      return new Response(head ? null : SECURITY_TXT, { headers: { ...SEC, "content-type": "text/plain; charset=utf-8" } });
    }
    return html(NOT_FOUND, 404, head);
  }
};
'''
worker = worker.replace("__PAGES__", J(out)).replace("__NF__", J(nf)).replace("__FAV__", J(fav)).replace("__SM__", J(sitemap)).replace("__SEC__", J(security)).replace("__CSP__", J(csp))
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "worker.js"), "w", encoding="utf8").write(worker)
PUB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist")
os.makedirs(PUB, exist_ok=True)
for k, v in out.items():
    name = "index" if k == "/" else k.strip("/").replace("/", "_")
    open(os.path.join(PUB, f"{name}.html"), "w", encoding="utf8").write(v)
print("worker bytes", len(worker.encode()))
