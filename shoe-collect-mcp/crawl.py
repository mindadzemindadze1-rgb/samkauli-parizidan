#!/usr/bin/env python3
"""Listing crawl + sitemap map + monitor + photo — merged into the unified
shoe MCP (formerly shoe-photo-mcp and shoe-monitor-mcp, same rules).

Firecrawl patterns: map = discover URLs from sitemap/robots without
crawling; crawl = bounded, paginated listing walk with a hard item cap.
Monitor: re-check each model every 2 days; blocked != removed, ever.
Photo: best product image + colour analysis ignoring white background.
"""
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

from colour import analyse_image_bytes
from extract import (canonical_url, decode, dedupe_products, extract_product,
                     extract_product_html, fetch, now_iso, page_images,
                     meta_tags, jsonld_products, strip_tags)

SHOE_WORDS = ["chaussure", "escarpin", "ballerine", "botte", "bottine",
              "sandale", "sneaker", "basket", "mocassin", "mule", "talon",
              "shoe", "heel", "boot", "sandal", "loafer", "pump"]
NON_PRODUCT = re.compile(
    r"(panier|cart|checkout|compte|account|login|connexion|wishlist|"
    r"favoris|aide|help|contact|livraison|retour|cgv|mentions|cookies|"
    r"newsletter|blog|guide|lookbook)", re.I)


# ------------------------------------------------------------------- map
def _sitemap_urls(xml_text):
    urls, sitemaps = [], []
    try:
        root = ET.fromstring(xml_text)
    except Exception:
        locs = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", xml_text)
        return locs, []
    for el in root.iter():
        tag = el.tag.rsplit("}", 1)[-1]
        if tag == "loc" and el.text:
            parent_is_index = "sitemapindex" in root.tag
            (sitemaps if parent_is_index else urls).append(el.text.strip())
    return urls, sitemaps


def discover_sitemap_urls(site_url, keyword=None, limit=500, max_sitemaps=12):
    """Firecrawl-'map': robots.txt Sitemap: lines + /sitemap.xml, index
    recursion bounded, shoe-keyword filter, no page crawling."""
    p = urlparse(site_url)
    origin = f"{p.scheme}://{p.netloc}"
    queue, seen_maps, found, notes = [], set(), [], []
    robots = fetch(origin + "/robots.txt", check_robots=False)
    if robots["state"] == "ok":
        for line in decode(robots["body"]).splitlines():
            if line.lower().startswith("sitemap:"):
                queue.append(line.split(":", 1)[1].strip())
    queue.append(origin + "/sitemap.xml")
    # French storefront first: other locales would duplicate the catalog.
    queue.sort(key=lambda u: (0 if "fr-fr" in u.lower() or "/fr/" in u.lower()
                              else 1, u))
    while queue and len(seen_maps) < max_sitemaps and len(found) < limit:
        sm = queue.pop(0)
        if sm in seen_maps:
            continue
        seen_maps.add(sm)
        res = fetch(sm)
        if res["state"] != "ok":
            notes.append(f"{sm}: {res['state']} {res['status']}")
            continue
        urls, sub = _sitemap_urls(decode(res["body"]))
        queue.extend(s for s in sub if s not in seen_maps)
        for u in urls:
            low = u.lower()
            if NON_PRODUCT.search(low):
                continue
            if keyword and keyword.lower() not in low:
                continue
            if not keyword and not any(w in low for w in SHOE_WORDS):
                continue
            found.append(u)
            if len(found) >= limit:
                break
    uniq = list(dict.fromkeys(found))
    return {"site": origin, "sitemaps_read": sorted(seen_maps),
            "count": len(uniq), "urls": uniq[:limit], "notes": notes,
            "discovered_at": now_iso()}


# ----------------------------------------------------------------- crawl
def listing_links(html, base):
    """Product links from a listing page: JSON-LD ItemList first, then
    anchors that look like product pages; deduped by canonical URL."""
    links, seen = [], set()

    def add(u, source):
        if not u:
            return
        u = urljoin(base, u)
        if urlparse(u).netloc != urlparse(base).netloc:
            return
        if NON_PRODUCT.search(u):
            return
        key = canonical_url(u)
        if key not in seen:
            seen.add(key)
            links.append({"url": u, "source": source})

    for m in re.finditer(r'"(?:url|@id)"\s*:\s*"(https?://[^"]+)"', html):
        u = m.group(1).replace("\\/", "/")
        if any(w in u.lower() for w in SHOE_WORDS) and u != base:
            add(u, "json-ld/itemlist")
    for m in re.finditer(r'(?is)<a\s[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', html):
        href, inner = m.group(1), strip_tags(m.group(2))
        if href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        u = urljoin(base, href)
        path = urlparse(u).path.lower()
        looks_product = (
            any(w in path for w in SHOE_WORDS)
            and re.search(r"(\d{4,}|\.html?$|/p/|/product|/produit)", path))
        if looks_product:
            add(u, "anchor")
    return links


def next_page_url(html, base):
    m = re.search(r'(?is)<link[^>]+rel=["\']next["\'][^>]*href=["\']([^"\']+)', html)
    if not m:
        m = re.search(r'(?is)<a[^>]+(?:rel=["\']next["\']|aria-label=["\'][^"\']*'
                      r'(?:suivant|next)[^"\']*["\']|class=["\'][^"\']*'
                      r'(?:next|suivant|pagination)[^"\']*["\'])[^>]*'
                      r'href=["\']([^"\']+)', html)
    if m:
        return urljoin(base, m.group(1))
    # ?page=N increment, only when the listing itself uses it
    p = urlparse(base)
    q = dict(parse_qsl(p.query))
    for key in ("page", "p", "start"):
        if key in q and q[key].isdigit():
            q[key] = str(int(q[key]) + 1)
            return urlunparse(p._replace(query=urlencode(q)))
    return None


def crawl_listing(start_url, max_pages=10, max_items=200, extract=False,
                  analyse_photo=False, store=None):
    """Bounded pagination walk. extract=False returns product URLs only
    (cheap); extract=True scrapes each product (1 req/s/host, capped)."""
    max_pages = max(1, min(int(max_pages), 60))
    max_items = max(1, min(int(max_items), 1000))
    visited, urls, seen, page_url, pages = set(), [], set(), start_url, 0
    notes = []
    while page_url and pages < max_pages and len(urls) < max_items:
        if canonical_url(page_url) in visited:
            notes.append("pagination loop stopped")
            break
        visited.add(canonical_url(page_url))
        res = fetch(page_url)
        pages += 1
        if res["state"] != "ok":
            notes.append(f"{page_url}: {res['state']} {res['status']}")
            break
        html = decode(res["body"])
        for link in listing_links(html, res["final_url"]):
            key = canonical_url(link["url"])
            if key not in seen:
                seen.add(key)
                urls.append(link["url"])
                if len(urls) >= max_items:
                    break
        page_url = next_page_url(html, res["final_url"])
    out = {"start_url": start_url, "pages_read": pages,
           "product_urls_found": len(urls), "urls": urls[:max_items],
           "next_page": page_url, "notes": notes, "crawled_at": now_iso()}
    if extract:
        records = [extract_product(u, analyse_photo=analyse_photo, store=store)
                   for u in urls[:max_items]]
        deduped = dedupe_products([r for r in records if r.get("state") == "ok"
                                   or r.get("name")])
        out["records"] = deduped["items"]
        out["duplicates_merged"] = deduped["duplicates_merged"]
        out["failed"] = [{"url": r["url"], "state": r["state"]}
                         for r in records if not r.get("name")]
    return out


# ----------------------------------------------------------------- photo
def get_product_photo(url, analyse_colour=True):
    """Merged shoe-photo-mcp: best real photo (JSON-LD/meta/srcset/
    hydration), optionally with background-ignoring colour analysis."""
    res = fetch(url)
    if res["state"] != "ok":
        return {"url": url, "state": res["state"],
                "http_status": res["status"],
                "note": "blocked pages go to the browser agent; no bypass"}
    html = decode(res["body"])
    products = jsonld_products(html)
    images = page_images(html, res["final_url"],
                         products[0] if products else None, meta_tags(html))
    out = {"url": url, "state": "ok" if images else "no_photo_found",
           "images": images, "image_url": images[0]["url"] if images else None}
    if analyse_colour and images:
        img = fetch(images[0]["url"], accept="image/*", check_robots=False)
        if img["state"] == "ok" and img["body"]:
            out["colour"] = analyse_image_bytes(img["body"])
    return out


# --------------------------------------------------------------- monitor
def parse_iso(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except Exception:
        return None


def is_due(last_checked_at, interval_days=2, at=None):
    last = parse_iso(last_checked_at)
    if last is None:
        return True
    at = at or datetime.now(timezone.utc)
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    return at - last >= timedelta(days=interval_days)


def check_product(url, previous=None, analyse_photo=False):
    """Merged shoe-monitor-mcp, now on the deep extractor: still listed,
    price/discount/stock changes vs the catalog row. Number stays stable.
    Blocked is NEVER removed."""
    previous = previous or {}
    record = extract_product(url, analyse_photo=analyse_photo)
    state = record.get("state", "error")
    changes = []
    if state in ("ok", "sold_out"):
        old_p, new_p = previous.get("price_eur"), record.get("price_eur")
        if old_p and new_p and abs(old_p - new_p) > 0.01:
            changes.append("price_down" if new_p < old_p else "price_up")
        old_d = previous.get("discount_percent")
        new_d = record.get("discount_percent")
        if old_d and not new_d:
            changes.append("discount_lost")
        elif new_d and not old_d:
            changes.append("discount_gained")
        elif old_d and new_d and old_d != new_d:
            changes.append("discount_changed")
        if previous.get("availability") == "in_stock" and state == "sold_out":
            changes.append("sold_out")
        if previous.get("availability") == "sold_out" and state == "ok":
            changes.append("back_in_stock")
    elif state == "removed":
        changes.append("removed")
    checked = now_iso()
    return {
        "number": previous.get("number"), "url": url, "state": state,
        "changes": changes, "record": record,
        "last_checked_at": checked,
        "next_check_at": (datetime.now(timezone.utc)
                          + timedelta(days=2)).isoformat(timespec="seconds"),
        "artifact_update": {
            "number": previous.get("number"), "url": url, "state": state,
            "price_eur": record.get("price_eur"),
            "old_price_eur": record.get("old_price_eur"),
            "discount_percent": record.get("discount_percent"),
            "availability": record.get("availability"),
            "sizes_eu": record.get("sizes_eu"),
            "colour_family": record.get("colour_family"),
            "last_checked_at": checked,
            # discount_lost is reported, not auto-deleted: Natia decides
            "action": ("mark_removed" if state == "removed" else
                       "mark_sold_out" if state == "sold_out" else
                       "needs_browser_agent" if state in
                       ("blocked", "needs_browser_agent", "robots_disallowed")
                       else "update_fields"),
        },
    }


def check_batch(items, force=False, limit=None, interval_days=2):
    due = [i for i in items
           if force or is_due(i.get("last_checked_at"), interval_days)]
    if limit:
        due = due[:int(limit)]
    results = [check_product(i.get("url") or i.get("store_url"), i)
               for i in due if i.get("url") or i.get("store_url")]
    summary = {}
    for r in results:
        summary[r["state"]] = summary.get(r["state"], 0) + 1
    return {"total": len(items), "due": len(due), "checked": len(results),
            "summary_by_state": summary,
            "changed": [r for r in results if r["changes"]],
            "results": results,
            "artifact_updates": [r["artifact_update"] for r in results]}


def due_models(items, interval_days=2):
    due = [i for i in items if is_due(i.get("last_checked_at"), interval_days)]
    return {"total": len(items), "due": len(due), "items": due}
