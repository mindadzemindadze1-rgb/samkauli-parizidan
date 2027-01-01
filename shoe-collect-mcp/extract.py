#!/usr/bin/env python3
"""Deep shoe-product extraction — core of the unified Paris Style MCP.

Patterns adapted (no paid keys, no bypass) from public MCP/scraping practice:
- Firecrawl-style surface: scrape (one page -> structured record),
  map (sitemap/robots URL discovery), crawl (bounded listing pagination).
- Zyte-style structured extraction: schema first, typed fields, provenance
  per field, quality score; structured data before selectors.
- Playwright-style honesty: JS-rendered pages are detected and returned as
  needs_browser_agent instead of guessed at (no headless browser bundled,
  no CAPTCHA/login/paywall bypass, no proxy rotation, no UA spoofing).

Extraction order per page: JSON-LD (all blocks, @graph, @type lists,
ProductGroup variants) -> microdata -> OpenGraph/product meta ->
hydration JSON (__NEXT_DATA__ etc.) -> visible-text heuristics (FR/EN).
Structured values are cross-checked against the visible page; divergence
is recorded, visible wins for price.
Politeness: robots.txt honoured, <=1 request/second/host, honest UA,
429 = hard stop for that host in this process, cache per run.
"""
import gzip
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from html import unescape
from urllib.error import HTTPError, URLError
from urllib.parse import (parse_qsl, urlencode, urljoin, urlparse,
                          urlunparse)
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser

from colour import analyse_image_bytes, colour_from_text

UA = "ParisStyleInternal/2.0 (+internal shoe catalog; contact via site owner)"
_last_request = {}
_blocked_hosts = set()
_cache = {}
_robots = {}


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------- fetching
def _robots_ok(url):
    p = urlparse(url)
    host = p.netloc
    if host not in _robots:
        rp = RobotFileParser()
        rp.set_url(f"{p.scheme}://{host}/robots.txt")
        try:
            req = Request(rp.url, headers={"User-Agent": UA})
            with urlopen(req, timeout=10) as r:
                rp.parse(r.read(500_000).decode("utf-8", "ignore").splitlines())
        except Exception:
            rp = None  # unreachable robots.txt: proceed politely, 1 req/s
        _robots[host] = rp
    rp = _robots[host]
    return True if rp is None else rp.can_fetch(UA, url)


def fetch(url, timeout=25, accept="text/html,application/xhtml+xml,*/*;q=0.8",
          check_robots=True, max_bytes=10_000_000):
    """One polite GET. Returns dict(status, content_type, body, final_url,
    state) where state in ok|blocked|removed|error|robots_disallowed."""
    host = urlparse(url).netloc
    if host in _blocked_hosts:
        return {"status": 429, "content_type": "", "body": b"",
                "final_url": url, "state": "blocked",
                "note": "host rate-limited earlier in this run; hard stop"}
    if url in _cache:
        return dict(_cache[url])
    if check_robots and not _robots_ok(url):
        return {"status": 0, "content_type": "", "body": b"",
                "final_url": url, "state": "robots_disallowed",
                "note": "robots.txt disallows this path for our UA"}
    wait = 1.0 - (time.time() - _last_request.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    _last_request[host] = time.time()
    req = Request(url, headers={
        "User-Agent": UA, "Accept": accept,
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5",
        "Accept-Encoding": "gzip"})
    try:
        with urlopen(req, timeout=timeout) as r:
            body = r.read(max_bytes)
            if r.headers.get("Content-Encoding") == "gzip":
                try:
                    body = gzip.decompress(body)
                except Exception:
                    pass
            out = {"status": r.status,
                   "content_type": r.headers.get_content_type(),
                   "body": body, "final_url": r.geturl(), "state": "ok"}
    except HTTPError as e:
        body = b""
        try:
            body = e.read(2_000_000)
        except Exception:
            pass
        if e.code == 429:
            _blocked_hosts.add(host)
            state = "blocked"
        elif e.code in (401, 403):
            state = "blocked"
        elif e.code in (404, 410):
            state = "removed"
        else:
            state = "error"
        out = {"status": e.code, "content_type": "", "body": body,
               "final_url": e.geturl() or url, "state": state}
    except Exception as e:  # URLError/timeout/IncompleteRead/etc
        out = {"status": 0, "content_type": "", "body": b"",
               "final_url": url, "state": "error",
               "note": f"{type(e).__name__}: {e}"}
    if out["state"] == "ok":
        _cache[url] = out
    return out


def decode(body):
    return body.decode("utf-8", "ignore") if isinstance(body, bytes) else str(body)


# ---------------------------------------------------------------- helpers
def as_list(v):
    return v if isinstance(v, list) else ([] if v is None else [v])


def text_of(v):
    if v is None:
        return None
    if isinstance(v, (str, int, float)):
        s = unescape(str(v)).strip()
        return s or None
    if isinstance(v, dict):
        for k in ("name", "@value", "url", "contentUrl"):
            if v.get(k):
                return text_of(v[k])
    if isinstance(v, list):
        for item in v:
            t = text_of(item)
            if t:
                return t
    return None


def parse_price(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v) if 0 < v < 100000 else None
    s = re.sub(r"[^\d.,]", "", str(v).replace("\u202f", "").replace("\xa0", "")
               .replace(" ", ""))
    if not s:
        return None
    if "," in s and "." in s:
        s = (s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".")
             else s.replace(",", ""))
    elif "," in s:
        s = s.replace(",", ".") if len(s.split(",")[-1]) != 3 else s.replace(",", "")
    try:
        f = float(s)
        return f if 0 < f < 100000 else None
    except Exception:
        return None


TRACKING = {"utm_source", "utm_medium", "utm_campaign", "utm_term",
            "utm_content", "gclid", "fbclid", "mc_cid", "mc_eid", "ref",
            "referrer", "srsltid", "_ga"}


def canonical_url(url):
    p = urlparse(url)
    q = [(k, v) for k, v in parse_qsl(p.query) if k.lower() not in TRACKING]
    path = re.sub(r"/+$", "", p.path) or "/"
    return urlunparse((p.scheme.lower(), p.netloc.lower(), path, "",
                       urlencode(sorted(q)), ""))


def strip_tags(html):
    html = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", html)
    html = re.sub(r"(?s)<[^>]+>", " ", html)
    return re.sub(r"\s+", " ", unescape(html)).strip()


# ------------------------------------------------------------- JSON-LD etc
def jsonld_entities(html):
    out = []
    for block in re.findall(
            r'(?is)<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
            html):
        block = unescape(block).strip()
        try:
            data = json.loads(block)
        except Exception:
            try:  # tolerate trailing commas, a common CMS defect
                data = json.loads(re.sub(r",\s*([}\]])", r"\1", block))
            except Exception:
                continue
        stack = as_list(data)
        while stack:
            item = stack.pop()
            if isinstance(item, dict):
                out.append(item)
                for key in ("@graph", "hasVariant", "isVariantOf", "itemListElement"):
                    stack.extend(as_list(item.get(key)))
                # nested offers stay attached to their product; no walk needed
            elif isinstance(item, list):
                stack.extend(item)
    return out


def _types(entity):
    return [str(t).lower() for t in as_list(entity.get("@type")) if t]


def jsonld_products(html):
    return [e for e in jsonld_entities(html)
            if any(t in ("product", "productgroup", "individualproduct")
                   for t in _types(e))]


def meta_tags(html):
    tags = {}
    for m in re.finditer(r"(?is)<meta\s+[^>]*>", html):
        tag = m.group(0)
        key = re.search(r'(?:property|name|itemprop)=["\']([^"\']+)["\']', tag, re.I)
        val = re.search(r'content=["\']([^"\']*)["\']', tag, re.I)
        if key and val:
            tags.setdefault(key.group(1).lower(), []).append(unescape(val.group(1)))
    return tags


def microdata(html):
    """Very small itemscope/itemprop reader (price/name/image/availability)."""
    out = {}
    for m in re.finditer(
            r'(?is)itemprop=["\'](name|price|priceCurrency|image|availability|'
            r'brand|color|material|sku)["\'][^>]*?(?:content=["\']([^"\']*)["\'])?'
            r'[^>]*>([^<]{0,120})', html):
        prop, content, inner = m.group(1), m.group(2), (m.group(3) or "").strip()
        out.setdefault(prop, content or inner)
    return out


def hydration_images(html, base):
    imgs = []
    for m in re.finditer(r'https?:\\?/\\?/[^"\'\s<>]+?\.(?:jpe?g|png|webp)(?:\?[^"\'\s<>]*)?',
                         html, re.I):
        u = m.group(0).replace("\\/", "/")
        if not re.search(r"(logo|icon|sprite|avatar|flag|payment)", u, re.I):
            imgs.append(urljoin(base, u))
    return imgs


def page_images(html, base, product=None, meta=None):
    seen, out = set(), []

    def add(u, source):
        if not u:
            return
        u = urljoin(base, unescape(str(u)).strip())
        if "${" in u or "{{" in u:
            return
        if u.startswith("http://"):
            u = "https://" + u[7:]
        if not u.startswith("http") or re.search(
                r"(logo|icon|sprite|avatar|placeholder|blank\.|1x1)", u, re.I):
            return
        key = canonical_url(u)
        if key not in seen:
            seen.add(key)
            out.append({"url": u, "source": source})

    if product:
        for img in as_list(product.get("image")):
            add(text_of(img), "json-ld")
    for key in ("og:image", "og:image:secure_url", "twitter:image"):
        for v in (meta or {}).get(key, []):
            add(v, "meta")
    for m in re.finditer(r'(?is)<img[^>]+>', html):
        tag = m.group(0)
        srcset = re.search(r'(?:srcset|data-srcset)=["\']([^"\']+)["\']', tag, re.I)
        if srcset:  # largest candidate
            cands = []
            for part in srcset.group(1).split(","):
                bits = part.strip().split()
                if bits:
                    w = 0
                    if len(bits) > 1 and bits[1].endswith("w"):
                        w = int(re.sub(r"\D", "", bits[1]) or 0)
                    cands.append((w, bits[0]))
            if cands:
                add(max(cands)[1], "img-srcset")
                continue
        src = re.search(r'(?:data-src|src)=["\']([^"\']+)["\']', tag, re.I)
        if src and not src.group(1).startswith("data:"):
            add(src.group(1), "img")
    for u in hydration_images(html, base)[:12]:
        add(u, "hydration-json")
    return out[:24]


# ------------------------------------------------------- visible heuristics
SIZE_RE = re.compile(r"\b(3[4-9]|4[0-8])(?:[.,]5)?\b")
HEEL_RES = [
    re.compile(r"(?:hauteur\s+(?:du\s+)?talon|talon|heel\s*height|heel)"
               r"[^0-9]{0,24}(\d+(?:[.,]\d+)?)\s*(cm|mm)", re.I),
    re.compile(r"(\d+(?:[.,]\d+)?)\s*(cm|mm)\s*(?:de\s+)?talon", re.I),
]
MATERIALS = [
    ("cuir verni", "patent leather"), ("cuir grainé", "grained leather"),
    ("cuir lisse", "smooth leather"), ("cuir", "leather"),
    ("daim", "suede"), ("nubuck", "nubuck"), ("velours", "velvet"),
    ("satin", "satin"), ("toile", "canvas"), ("mesh", "mesh"),
    ("textile", "textile"), ("synthétique", "synthetic"),
    ("similicuir", "faux leather"), ("caoutchouc", "rubber"),
    ("liège", "cork"), ("raphia", "raffia"), ("denim", "denim"),
    ("leather", "leather"), ("suede", "suede"),
]
SOLD_OUT = ["rupture de stock", "épuisé", "epuise", "indisponible",
            "sold out", "out of stock", "plus disponible", "victime de son succès"]
CATEGORY_WORDS = [
    ("boots", ["botte", "bottine", "boot", "chelsea"]),
    ("heels", ["escarpin", "talon aiguille", "pump", "stiletto"]),
    ("ballet", ["ballerine", "ballet", "mocassin", "loafer", "derby", "richelieu"]),
    ("sport", ["sneaker", "basket", "running", "sport"]),
    ("open", ["sandale", "sandal", "mule", "tong", "nu-pied", "espadrille"]),
    ("low", ["chaussure plate", "flat", "babies", "mary jane"]),
]


def extract_sizes(text, product=None):
    sizes = set()
    if product:
        for v in as_list(product.get("size")):
            m = SIZE_RE.search(str(v))
            if m:
                sizes.add(str(v).strip())
        for offer in as_list(product.get("offers")):
            if isinstance(offer, dict):
                for v in as_list(offer.get("size")):
                    sizes.add(str(v).strip())
    # Visible size selector area only: numbers near "pointure/taille/size"
    for m in re.finditer(r"(?i)(pointure|taille|size|eu\b)(.{0,260})", text):
        for s in SIZE_RE.findall(m.group(2)):
            sizes.add(s)
        for s in re.findall(r"\b(3[4-9]|4[0-8])[.,]5\b", m.group(2)):
            sizes.add(s + ".5")
    def key(s):
        try:
            return float(str(s).replace(",", "."))
        except Exception:
            return 99
    return sorted(sizes, key=key)


def extract_heel_cm(text, product=None):
    if product:
        for prop in as_list(product.get("additionalProperty")):
            if isinstance(prop, dict) and re.search(
                    r"talon|heel", str(prop.get("name", "")), re.I):
                v = parse_price(prop.get("value"))
                if v:
                    return round(v / 10, 1) if v > 30 else v
    for rx in HEEL_RES:
        m = rx.search(text)
        if m:
            v = float(m.group(1).replace(",", "."))
            return round(v / 10, 1) if m.group(2).lower() == "mm" else v
    return None


def extract_materials(text, product=None):
    found = []
    if product and product.get("material"):
        found.append(text_of(product["material"]))
    low = " " + text.lower() + " "
    for fr, en in MATERIALS:
        if fr in low and en not in found:
            found.append(en)
    return [f for f in found if f][:6]


def visible_prices(html, text):
    """Old price from <del>/<s>, discount badge, first € amounts."""
    old = None
    for m in re.finditer(r"(?is)<(?:del|s|strike)\b[^>]*>(.*?)</(?:del|s|strike)\s*>", html):
        old = parse_price(strip_tags(m.group(1)))
        if old:
            break
    disc = None
    m = re.search(r"-\s?(\d{1,2})\s?%", text)
    if m:
        disc = int(m.group(1))
    # Visible current price must not read the struck-through old price.
    live_text = strip_tags(re.sub(
        r"(?is)<(?:del|s|strike)\b[^>]*>.*?</(?:del|s|strike)\s*>", " ", html))
    amounts = [parse_price(a) for a in
               re.findall(r"(\d[\d\s\u202f\xa0]*(?:[.,]\d{2})?)\s*€",
                          live_text[:6000])]
    amounts = [a for a in amounts if a and 5 <= a <= 5000]
    return old, disc, amounts


AVAILABILITY = {"instock": "in_stock", "limitedavailability": "in_stock",
                "preorder": "preorder", "outofstock": "sold_out",
                "soldout": "sold_out", "discontinued": "removed",
                "unavailable": "sold_out"}


def norm_availability(v):
    if not v:
        return None
    key = re.sub(r"[^a-z]", "", str(v).lower().rsplit("/", 1)[-1])
    return AVAILABILITY.get(key)


def js_rendered_hint(html, text):
    """Playwright-pattern honesty: detect SPA shells with no product data."""
    signals = []
    if re.search(r'id=["\'](__next|root|app)["\']', html) and len(text) < 600:
        signals.append("spa-shell")
    if "enable javascript" in text.lower() or "activer javascript" in text.lower():
        signals.append("noscript-warning")
    if len(re.findall(r"(?i)<script", html)) > 25 and len(text) < 400:
        signals.append("script-heavy-empty-body")
    return signals


# ---------------------------------------------------------------- product
def extract_product_html(html, url, final_url=None, analyse_photo=False,
                         store=None):
    """Parse one product page's HTML into the unified record. No network
    unless analyse_photo=True (fetches the main image, politely)."""
    base = final_url or url
    text = strip_tags(html)
    meta = meta_tags(html)
    micro = microdata(html)
    products = jsonld_products(html)
    product = products[0] if products else {}
    offers = [o for o in as_list(product.get("offers")) if isinstance(o, dict)]
    offer = offers[0] if offers else {}
    provenance = {}

    def pick(field, candidates):
        for value, source in candidates:
            if value not in (None, "", []):
                provenance[field] = source
                return value
        provenance[field] = None
        return None

    name = pick("name", [(text_of(product.get("name")), "json-ld"),
                         ((meta.get("og:title") or [None])[0], "meta"),
                         (micro.get("name"), "microdata")])
    if not name:
        m = re.search(r"(?is)<title[^>]*>(.*?)</title>", html)
        name = strip_tags(m.group(1)) if m else None
        provenance["name"] = "title" if name else None
    brand = pick("brand", [(text_of(product.get("brand")), "json-ld"),
                           (micro.get("brand"), "microdata"),
                           ((meta.get("product:brand") or [None])[0], "meta")])
    sku = pick("sku", [(text_of(product.get("sku") or product.get("mpn")
                                 or product.get("gtin13")), "json-ld"),
                       (micro.get("sku"), "microdata")])
    description = pick("description",
                       [(text_of(product.get("description")), "json-ld"),
                        ((meta.get("og:description") or [None])[0], "meta")])
    if description:
        description = strip_tags(description)[:600]

    structured_price = parse_price(
        offer.get("price") or offer.get("lowPrice")
        or (meta.get("product:price:amount") or [None])[0]
        or micro.get("price"))
    currency = (text_of(offer.get("priceCurrency"))
                or (meta.get("product:price:currency") or [None])[0]
                or micro.get("priceCurrency") or "EUR")
    old_visible, disc_visible, amounts = visible_prices(html, text)
    price, price_source, divergence = structured_price, "structured", None
    if amounts and structured_price and abs(amounts[0] - structured_price) > 0.01:
        # Structured data is a claim; the visible page wins (recorded).
        if amounts[0] < structured_price or old_visible == structured_price:
            divergence = {"structured_price": structured_price,
                          "visible_price": amounts[0]}
            price, price_source = amounts[0], "visible"
    if price is None and amounts:
        price, price_source = amounts[0], "visible"
    provenance["price_eur"] = price_source if price else None

    old_price = old_visible
    if old_price is None and divergence:
        old_price = divergence["structured_price"]
    if old_price is not None and price is not None and old_price <= price:
        old_price = None
    discount = disc_visible
    if discount is None and old_price and price:
        discount = round((1 - price / old_price) * 100)
    if discount is not None and not (0 < discount < 95):
        discount = None

    availability = pick("availability", [
        (norm_availability(offer.get("availability") or micro.get("availability")),
         "structured")])
    if availability is None:
        low = text.lower()
        availability = "sold_out" if any(s in low for s in SOLD_OUT) else "unknown"
        provenance["availability"] = "visible-text" if availability != "unknown" else None

    images = page_images(html, base, product, meta)
    provenance["images"] = images[0]["source"] if images else None
    colour_text = colour_from_text(
        " ".join(filter(None, [text_of(product.get("color")),
                               micro.get("color"), name or "",
                               (meta.get("og:title") or [""])[0]])))
    colour_photo = None
    if analyse_photo and images:
        img = fetch(images[0]["url"], accept="image/*", check_robots=False)
        if img["state"] == "ok" and img["body"]:
            colour_photo = analyse_image_bytes(img["body"])
    # Photo wins over store text — that mismatch mixed the colour filters.
    if colour_photo and colour_photo.get("family") not in (None, "unknown"):
        colour_family, colour_source = colour_photo["family"], "photo"
    elif colour_text:
        colour_family, colour_source = colour_text["family"], "store-text"
    else:
        colour_family, colour_source = "unknown", None
    provenance["colour_family"] = colour_source

    sizes = extract_sizes(text, product)
    heel = extract_heel_cm(text, product)
    materials = extract_materials(text, product)
    category = None
    hay = (name or "").lower() + " " + url.lower()
    for cat, words in CATEGORY_WORDS:
        if any(w in hay for w in words):
            category = cat
            break
    if category is None and heel and heel >= 4:
        category = "heels"

    record = {
        "name": name, "brand": brand, "store": store,
        "sku": sku, "category": category,
        "price_eur": price, "old_price_eur": old_price,
        "discount_percent": discount, "currency": currency,
        "availability": availability,
        "sizes_eu": sizes, "heel_cm": heel, "materials": materials,
        "colour_family": colour_family,
        "colour_text": colour_text, "colour_photo": colour_photo,
        "images": images, "image_url": images[0]["url"] if images else None,
        "description": description,
        "url": url, "canonical_url": canonical_url(base),
        "extracted_at": now_iso(),
        "provenance": provenance,
        "price_divergence": divergence,
        "js_signals": js_rendered_hint(html, text),
    }
    record["fingerprint"] = fingerprint(record)
    record["quality"] = validate_product(record)
    if record["js_signals"] and not name and price is None:
        record["state"] = "needs_browser_agent"
    elif availability == "removed":
        record["state"] = "removed"
    elif availability == "sold_out":
        record["state"] = "sold_out"
    else:
        record["state"] = "ok"
    return record


def extract_product(url, analyse_photo=False, store=None):
    """Firecrawl-'scrape' equivalent for one shoe product page."""
    res = fetch(url)
    if res["state"] != "ok":
        return {"url": url, "canonical_url": canonical_url(url),
                "state": res["state"], "http_status": res["status"],
                "note": res.get("note") or
                ("blocked: hand to browser agent, never treat as removed"
                 if res["state"] == "blocked" else res["state"]),
                "extracted_at": now_iso()}
    record = extract_product_html(decode(res["body"]), url,
                                  res["final_url"], analyse_photo, store)
    record["http_status"] = res["status"]
    return record


# --------------------------------------------------------------- validation
def validate_product(r):
    """Quality gate: score 0-100 + explicit issues. Null is honest;
    a record that must fill every field invents garbage."""
    issues, score = [], 100
    if not r.get("name"):
        issues.append("missing name"); score -= 30
    elif len(r["name"]) < 4 or re.search(r"cookie|accepter|menu", r["name"], re.I):
        issues.append("suspicious name (nav/cookie text?)"); score -= 25
    if r.get("price_eur") is None:
        issues.append("missing price"); score -= 30
    elif not (5 <= r["price_eur"] <= 5000):
        issues.append("price outside plausible shoe range"); score -= 20
    if not r.get("image_url"):
        issues.append("missing photo"); score -= 20
    if not r.get("brand"):
        issues.append("missing brand"); score -= 8
    if not r.get("sizes_eu"):
        issues.append("no sizes found"); score -= 6
    if r.get("colour_family") in (None, "unknown"):
        issues.append("colour unknown"); score -= 6
    if r.get("discount_percent") and not r.get("old_price_eur"):
        issues.append("discount badge without old price"); score -= 4
    if r.get("old_price_eur") and r.get("price_eur") and r.get("discount_percent"):
        expect = round((1 - r["price_eur"] / r["old_price_eur"]) * 100)
        if abs(expect - r["discount_percent"]) > 3:
            issues.append(f"discount mismatch: badge {r['discount_percent']}% "
                          f"vs prices {expect}%"); score -= 10
    if r.get("price_divergence"):
        issues.append("structured vs visible price diverged; visible used")
        score -= 5
    if r.get("heel_cm") is not None and not (0 <= r["heel_cm"] <= 20):
        issues.append("implausible heel height"); score -= 8
    score = max(0, score)
    return {"score": score, "issues": issues,
            "verdict": "accept" if score >= 70 else
                       "review" if score >= 45 else "reject"}


def fingerprint(r):
    raw = "|".join(str(r.get(k) or "").lower().strip() for k in
                   ("brand", "name", "colour_family", "sku"))
    if not raw.strip("|"):
        raw = r.get("canonical_url") or r.get("url") or ""
    return hashlib.sha256(raw.encode()).hexdigest()[:20]


def dedupe_products(items):
    """Merge duplicates by canonical URL, then fingerprint; keep the
    highest-quality record, union images/sizes, never renumber."""
    by_key, order, merged = {}, [], 0
    for item in items:
        keys = [("url", item.get("canonical_url") or canonical_url(item.get("url", ""))),
                ("fp", item.get("fingerprint") or fingerprint(item))]
        hit = next((by_key[k] for k in keys if k in by_key), None)
        if hit is None:
            rec = dict(item)
            order.append(rec)
            for k in keys:
                by_key[k] = rec
            continue
        merged += 1
        keep, drop = (hit, item) if (hit.get("quality", {}).get("score", 0)
                                     >= item.get("quality", {}).get("score", 0)) \
            else (item, hit)
        if keep is not hit:
            order[order.index(hit)] = keep
            for k in keys:
                by_key[k] = keep
        seen = {i["url"] for i in keep.get("images", [])}
        for img in drop.get("images", []):
            if img["url"] not in seen:
                keep.setdefault("images", []).append(img)
        keep["sizes_eu"] = sorted(set(keep.get("sizes_eu", []))
                                   | set(drop.get("sizes_eu", [])),
                                   key=lambda s: float(str(s).replace(",", "."))
                                   if re.match(r"^[\d.,]+$", str(s)) else 99)
        for field in ("brand", "sku", "heel_cm", "old_price_eur",
                      "discount_percent", "image_url", "number"):
            if keep.get(field) in (None, "") and drop.get(field) not in (None, ""):
                keep[field] = drop[field]
        keep["quality"] = validate_product(keep)
    return {"total_in": len(items), "unique": len(order),
            "duplicates_merged": merged, "items": order}
