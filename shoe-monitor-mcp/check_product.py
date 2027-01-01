#!/usr/bin/env python3
"""Legitimate product-page monitor for the internal Paris shoe catalog.

Checks a public product page every 2 days: still listed, discount present,
price changed, sold out / removed.

Methods (no bypass): one honest-UA GET, then parse what the page itself
publishes — JSON-LD Product/Offer, OpenGraph/product meta tags, embedded
JSON price fields, and visible sold-out / discount text.
403 / 429 / CAPTCHA / login walls are reported as `blocked` and are NEVER
treated as "removed": those models go to the browser agent instead.
Rate: at most 1 request/second per host. No login, no paywall bypass,
no CAPTCHA solving, no proxy rotation, no header spoofing beyond a
normal Accept-Language.
"""
import json, re, sys, time
from datetime import datetime, timedelta, timezone
from html import unescape
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

UA = "Mozilla/5.0 (compatible; ParisStyleInternal/1.0; +internal catalog monitor)"
CHECK_INTERVAL = timedelta(days=2)
_last = {}


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def parse_iso(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except Exception:
        return None


def is_due(last_checked_at, interval_days=2, at=None):
    """True when a model has never been checked or its 2 days are up."""
    last = parse_iso(last_checked_at)
    if last is None:
        return True
    at = at or datetime.now(timezone.utc)
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    return at - last >= timedelta(days=interval_days)


def fetch(url, timeout=20):
    host = urlparse(url).netloc
    wait = 1.0 - (time.time() - _last.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    _last[host] = time.time()
    req = Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5",
    })
    try:
        with urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get_content_type(), r.read(8_000_000), r.geturl()
    except HTTPError as e:
        # 404/410 are real answers (removed); 403/429 are blocks.
        body = b""
        try:
            body = e.read(2_000_000)
        except Exception:
            pass
        return e.code, (e.headers.get_content_type() if e.headers else ""), body, e.geturl() or url


def parse_price(v):
    """'1 299,00 €' / '129.99' / 129.99 -> 1299.0 / 129.99 ; None if unusable."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v) if v > 0 else None
    s = re.sub(r"[^\d.,]", "", str(v).replace("\u202f", "").replace("\xa0", "").replace(" ", ""))
    if not s:
        return None
    if "," in s and "." in s:  # 1.299,00 or 1,299.00 — last separator is decimal
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if len(s.split(",")[-1]) != 3 else s.replace(",", "")
    try:
        f = float(s)
        return f if f > 0 else None
    except Exception:
        return None


AVAILABILITY = {
    "instock": "in_stock", "in_stock": "in_stock", "available": "in_stock",
    "limitedavailability": "in_stock", "preorder": "preorder",
    "outofstock": "sold_out", "out_of_stock": "sold_out", "soldout": "sold_out",
    "discontinued": "removed", "unavailable": "sold_out",
}


def norm_availability(v):
    if not v:
        return None
    key = re.sub(r"[^a-z_]", "", str(v).lower().rsplit("/", 1)[-1])
    return AVAILABILITY.get(key)


def _walk_products(x, out):
    if isinstance(x, dict):
        t = x.get("@type")
        types = t if isinstance(t, list) else [t]
        if any(str(i).lower() == "product" for i in types if i):
            out.append(x)
        for v in x.values():
            _walk_products(v, out)
    elif isinstance(x, list):
        for i in x:
            _walk_products(i, out)


def parse_jsonld(html):
    products = []
    for m in re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
                        html, re.S | re.I):
        try:
            _walk_products(json.loads(unescape(m.strip())), products)
        except Exception:
            continue
    if not products:
        return {}
    p = products[0]
    offers = p.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    if isinstance(offers, dict) and isinstance(offers.get("offers"), list) and offers["offers"]:
        offers = offers["offers"][0]
    price = parse_price(offers.get("price") or offers.get("lowPrice"))
    return {
        "name": p.get("name"), "sku": p.get("sku") or p.get("mpn"),
        "price": price, "currency": offers.get("priceCurrency"),
        "availability": norm_availability(offers.get("availability")),
        "source": "json-ld",
    }


def parse_meta(html):
    def meta(*names):
        for n in names:
            for pat in (rf'<meta[^>]+(?:property|name|itemprop)=["\']{re.escape(n)}["\'][^>]+content=["\']([^"\']+)',
                        rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name|itemprop)=["\']{re.escape(n)}["\']'):
                m = re.search(pat, html, re.I)
                if m:
                    return unescape(m.group(1))
        return None
    price = parse_price(meta("product:price:amount", "og:price:amount", "twitter:data1", "price"))
    if price is None:
        return {}
    return {
        "name": meta("og:title", "twitter:title"),
        "price": price,
        "currency": meta("product:price:currency", "og:price:currency"),
        "availability": norm_availability(meta("product:availability", "og:availability")),
        "source": "meta",
    }


def parse_embedded(html):
    """Embedded-JSON price fields (__NEXT_DATA__ style). Conservative keys only."""
    price = old = None
    for key in ("currentPrice", "salePrice", "finalPrice", "priceValue", "price"):
        m = re.search(rf'"{key}"\s*:\s*"?([\d][\d\s.,]*)"?', html)
        if m:
            price = parse_price(m.group(1))
            if price:
                break
    for key in ("oldPrice", "originalPrice", "regularPrice", "wasPrice", "priceBeforeDiscount",
                "listPrice", "retailPrice"):
        m = re.search(rf'"{key}"\s*:\s*"?([\d][\d\s.,]*)"?', html)
        if m:
            old = parse_price(m.group(1))
            if old:
                break
    if price is None and old is None:
        return {}
    return {"price": price, "old_price": old, "source": "embedded-json"}


SOLD_OUT_TEXT = [
    r"rupture de stock", r"[ée]puis[ée]", r"indisponible", r"plus disponible",
    r"article (?:indisponible|introuvable)", r"produit (?:indisponible|introuvable)",
    r"sold out", r"out of stock", r"currently unavailable", r"no longer available",
    r"ce produit n.existe plus", r"page introuvable",
]
CAPTCHA_TEXT = [r"captcha", r"are you a robot", r"verify you are human",
                r"access denied", r"acc[èe]s refus[ée]", r"cloudflare"]


def parse_page(html, final_url, original_url):
    """Pure parser (unit-testable offline). Returns observed fields."""
    text = re.sub(r"<[^>]+>", " ", html)
    low = text.lower()
    data = {}
    for parser in (parse_jsonld, parse_meta, parse_embedded):
        got = parser(html)
        for k, v in got.items():
            if v is not None and data.get(k) is None:
                data[k] = v
    # Old / strikethrough price from visible markup.
    if data.get("old_price") is None:
        m = re.search(r"<(?:del|s|strike)[^>]*>\s*([\d][\d\s.,]*)\s*(?:€|eur)?", html, re.I)
        if m:
            data["old_price"] = parse_price(m.group(1))
    # Explicit discount badge, e.g. -50% / −30 %.
    m = re.search(r"[-−]\s*(\d{1,2})\s*%", text)
    if m:
        data["discount_badge_percent"] = int(m.group(1))
    price, old = data.get("price"), data.get("old_price")
    if price and old and old > price:
        data["discount_percent"] = round((1 - price / old) * 100)
    elif data.get("discount_badge_percent"):
        data["discount_percent"] = data["discount_badge_percent"]
    if data.get("availability") is None and any(re.search(p, low) for p in SOLD_OUT_TEXT):
        data["availability"] = "sold_out"
    data["captcha"] = any(re.search(p, low) for p in CAPTCHA_TEXT)
    data["redirected"] = bool(final_url and original_url and
                              urlparse(final_url).path.rstrip("/") != urlparse(original_url).path.rstrip("/"))
    return data


def classify(status, data, previous):
    """-> (state, changes, suggested_action). Never guess removal from a block."""
    prev_price = parse_price((previous or {}).get("price_eur") or (previous or {}).get("price"))
    prev_old = parse_price((previous or {}).get("old_price_eur") or (previous or {}).get("old_price"))
    prev_discount = (previous or {}).get("discount_percent")
    if prev_discount is None and prev_price and prev_old and prev_old > prev_price:
        prev_discount = round((1 - prev_price / prev_old) * 100)
    prev_avail = (previous or {}).get("availability")

    if status in (404, 410):
        return "removed", ["removed"], "remove_or_mark_removed"
    if status in (401, 403, 429) or data.get("captcha"):
        return "blocked", [], "needs_browser_agent"
    if status is None or status >= 500:
        return "unreachable", [], "retry_next_cycle"
    if data.get("availability") == "removed":
        return "removed", ["removed"], "remove_or_mark_removed"

    price = data.get("price")
    if price is None and data.get("availability") is None:
        # Page loads but publishes nothing we can read: could be a soft-404
        # redirect to a category, or a JS-only page. Do not delete on this.
        state = "possibly_removed" if data.get("redirected") else "unknown"
        return state, [], "needs_browser_agent"

    changes = []
    if prev_price and price and abs(price - prev_price) >= 0.01:
        changes.append("price_up" if price > prev_price else "price_down")
    discount = data.get("discount_percent")
    if prev_discount and not discount:
        changes.append("discount_lost")
    elif discount and not prev_discount:
        changes.append("discount_gained")
    elif discount and prev_discount and discount != prev_discount:
        changes.append("discount_changed")
    avail = data.get("availability") or "in_stock"
    if avail == "sold_out" and prev_avail != "sold_out":
        changes.append("sold_out")
    elif avail == "in_stock" and prev_avail == "sold_out":
        changes.append("back_in_stock")

    if avail == "sold_out":
        return "sold_out", changes, "mark_sold_out"
    return "listed", changes, ("update" if changes else "keep")


def check_product(url, previous=None, timeout=20):
    """Check one public product page. `previous` = catalog row fields:
    {number, price_eur, old_price_eur, discount_percent, availability,
     last_checked_at} (all optional)."""
    checked = now_iso()
    result = {
        "url": url, "number": (previous or {}).get("number"),
        "checked_at": checked,
        "next_check_at": (datetime.now(timezone.utc) + CHECK_INTERVAL).isoformat(timespec="seconds"),
        "status": None, "state": "unreachable", "changes": [],
        "suggested_action": "retry_next_cycle", "blocked": False, "error": None,
    }
    if not re.match(r"^https?://", url or ""):
        result.update(state="invalid_url", suggested_action="fix_url", error="not an http(s) URL")
        return result
    try:
        status, ctype, body, final = fetch(url, timeout=timeout)
    except (URLError, TimeoutError, OSError) as e:
        # Connection dropped / DNS / TLS: a block or outage, not a removal.
        result.update(blocked=True, state="blocked", suggested_action="needs_browser_agent",
                      error=f"{type(e).__name__}: {e}")
        return result
    result.update(status=status, final_url=final)
    html = body.decode("utf-8", "ignore") if body else ""
    data = parse_page(html, final, url) if html else {}
    state, changes, action = classify(status, data, previous)
    result.update(
        state=state, changes=changes, suggested_action=action,
        blocked=(state == "blocked"),
        name=data.get("name"), sku=data.get("sku"),
        price=data.get("price"), old_price=data.get("old_price"),
        currency=data.get("currency") or ("EUR" if data.get("price") else None),
        discount_percent=data.get("discount_percent"),
        has_discount=bool(data.get("discount_percent")),
        availability=data.get("availability"),
        source=data.get("source"),
        previous_price=parse_price((previous or {}).get("price_eur") or (previous or {}).get("price")),
        previous_discount_percent=(previous or {}).get("discount_percent"),
    )
    if state == "blocked":
        result["error"] = f"HTTP {status} / bot-check — not bypassed; use browser agent"
    return result


def check_batch(items, force=False, limit=None, interval_days=2):
    """Check due models only (last check >= interval_days ago), sequentially.
    items: [{number, url, price_eur, old_price_eur, discount_percent,
             availability, last_checked_at}]"""
    due, skipped = [], 0
    for it in items or []:
        if force or is_due(it.get("last_checked_at"), interval_days):
            due.append(it)
        else:
            skipped += 1
    if limit:
        due = due[: int(limit)]
    results = [check_product(it.get("url", ""), previous=it) for it in due]
    summary = {}
    for r in results:
        summary[r["state"]] = summary.get(r["state"], 0) + 1
    return {
        "checked_at": now_iso(), "interval_days": interval_days,
        "total": len(items or []), "due": len(due), "skipped_not_due": skipped,
        "summary_by_state": summary,
        "changed": [r for r in results if r["changes"]],
        "results": results,
        "artifact_updates": [
            {"number": r["number"], "url": r["url"], "action": r["suggested_action"],
             "state": r["state"], "changes": r["changes"], "price": r["price"],
             "old_price": r["old_price"], "discount_percent": r["discount_percent"],
             "availability": r["availability"], "checked_at": r["checked_at"],
             "next_check_at": r["next_check_at"]}
            for r in results if r["suggested_action"] != "keep"
        ],
    }


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--batch":
        items = json.load(open(sys.argv[2], encoding="utf-8"))
        print(json.dumps(check_batch(items, force="--force" in sys.argv),
                         ensure_ascii=False, indent=2))
    else:
        prev = json.loads(sys.argv[2]) if len(sys.argv) > 2 else None
        print(json.dumps(check_product(sys.argv[1], prev), ensure_ascii=False, indent=2))
