#!/usr/bin/env python3
"""Unified Paris Style shoe MCP server (stdio, JSON-RPC 2.0).

One system merging collection + monitoring + photo:
  scrape_product   deep structured extraction of one product page
  crawl_listing    bounded paginated listing walk (+optional extraction)
  map_site         sitemap/robots URL discovery (no crawling)
  get_product_photo best photo + colour from photo (white bg ignored)
  analyse_photo_colour  colour family from an image URL
  validate_product quality gate for a record
  dedupe_products  merge duplicates, keep best quality, keep numbers
  check_product    monitor one model vs catalog row (2-day cycle)
  check_batch      monitor all due models
  due_models       which models are due (no network)
  schema           the unified record schema + rules

Returns structuredContent alongside text (MCP structured-output pattern).
No paid keys, no login/CAPTCHA/paywall bypass, robots honoured,
<=1 request/second/host, 429 = hard stop for that host.
Run: python3 server.py
"""
import json
import sys

from colour import analyse_image_bytes
from crawl import (check_batch, check_product, crawl_listing,
                   discover_sitemap_urls, due_models, get_product_photo)
from extract import dedupe_products, extract_product, fetch, validate_product

SCHEMA = {
    "record_fields": {
        "number": "stable simple sequential model number from the site; never reused",
        "name": "str", "brand": "str|null", "store": "str|null",
        "sku": "str|null", "category": "boots|heels|ballet|sport|open|low|null",
        "price_eur": "number|null", "old_price_eur": "number|null",
        "discount_percent": "int|null", "currency": "EUR",
        "availability": "in_stock|sold_out|preorder|removed|unknown",
        "sizes_eu": ["EU sizes as strings, e.g. '38', '38.5'"],
        "heel_cm": "number|null", "materials": ["normalised English"],
        "colour_family": "from photo (white bg ignored) else store text",
        "colour_text": "store-word match or null",
        "colour_photo": "palette/shares/confidence or null",
        "images": [{"url": "...", "source": "json-ld|meta|img-srcset|img|hydration-json"}],
        "image_url": "main photo", "description": "str|null",
        "url": "source", "canonical_url": "tracking params stripped",
        "extracted_at": "ISO", "provenance": "field -> source",
        "price_divergence": "structured vs visible, visible wins",
        "fingerprint": "dedupe hash", "quality": "{score, issues, verdict}",
        "state": "ok|sold_out|removed|blocked|needs_browser_agent|robots_disallowed|error",
    },
    "rules": [
        "blocked/JS-rendered is never 'removed' — hand to browser agent",
        "robots.txt honoured, <=1 req/s/host, honest UA, 429 hard stop",
        "no login/CAPTCHA/paywall bypass, no proxy rotation, no paid keys",
        "photo colour beats store colour text when they disagree",
        "discount_lost is reported, not auto-deleted; Natia decides",
        "model numbers are stable across updates and deduplication",
    ],
}

TOOLS = [
    {"name": "scrape_product",
     "description": "Deep-extract one public shoe product page: name, brand, price, old price, discount, stock, EU sizes, heel cm, materials, colour (photo ignoring white background when analyse_photo), all images, provenance, quality score. Blocked/JS pages return state for the browser agent, never guessed.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"}, "analyse_photo": {"type": "boolean"},
         "store": {"type": "string"}}, "required": ["url"],
         "additionalProperties": False}},
    {"name": "crawl_listing",
     "description": "Walk a sale/category listing with pagination (rel=next / page param), bounded by max_pages/max_items. extract=true also scrapes each product and dedupes.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"}, "max_pages": {"type": "integer"},
         "max_items": {"type": "integer"}, "extract": {"type": "boolean"},
         "analyse_photo": {"type": "boolean"}, "store": {"type": "string"}},
         "required": ["url"], "additionalProperties": False}},
    {"name": "map_site",
     "description": "Discover shoe product URLs from robots.txt + sitemap.xml (index recursion, bounded) without crawling pages.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"}, "keyword": {"type": "string"},
         "limit": {"type": "integer"}}, "required": ["url"],
         "additionalProperties": False}},
    {"name": "get_product_photo",
     "description": "Best real product photo(s) via JSON-LD/meta/srcset/hydration, with background-ignoring colour analysis.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"}, "analyse_colour": {"type": "boolean"}},
         "required": ["url"], "additionalProperties": False}},
    {"name": "analyse_photo_colour",
     "description": "Colour family/palette/confidence from an image URL; white studio background is ignored so red never reads as white/black-mixed.",
     "inputSchema": {"type": "object", "properties": {
         "image_url": {"type": "string"}}, "required": ["image_url"],
         "additionalProperties": False}},
    {"name": "validate_product",
     "description": "Quality gate: score 0-100, issues, accept/review/reject for a record.",
     "inputSchema": {"type": "object", "properties": {
         "record": {"type": "object"}}, "required": ["record"],
         "additionalProperties": False}},
    {"name": "dedupe_products",
     "description": "Merge duplicates by canonical URL/fingerprint, keep highest quality, union images/sizes, preserve model numbers.",
     "inputSchema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object"}}},
         "required": ["items"], "additionalProperties": False}},
    {"name": "check_product",
     "description": "Monitor one model vs its catalog row: still listed, price/discount/stock changes, artifact_update with stable number. Blocked != removed.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"}, "previous": {"type": "object"},
         "analyse_photo": {"type": "boolean"}}, "required": ["url"],
         "additionalProperties": False}},
    {"name": "check_batch",
     "description": "Monitor every due model (default: last checked >=2 days ago), sequential 1 req/s/host, returns summary, changed, artifact_updates.",
     "inputSchema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object"}},
         "force": {"type": "boolean"}, "limit": {"type": "integer"},
         "interval_days": {"type": "number"}}, "required": ["items"],
         "additionalProperties": False}},
    {"name": "due_models",
     "description": "Filter catalog rows due for re-check. No network.",
     "inputSchema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object"}},
         "interval_days": {"type": "number"}}, "required": ["items"],
         "additionalProperties": False}},
    {"name": "schema",
     "description": "Unified record schema and operating rules.",
     "inputSchema": {"type": "object", "properties": {},
         "additionalProperties": False}},
]


def call(name, a):
    if name == "scrape_product":
        return extract_product(a["url"], bool(a.get("analyse_photo")),
                               a.get("store"))
    if name == "crawl_listing":
        return crawl_listing(a["url"], a.get("max_pages", 10),
                             a.get("max_items", 200), bool(a.get("extract")),
                             bool(a.get("analyse_photo")), a.get("store"))
    if name == "map_site":
        return discover_sitemap_urls(a["url"], a.get("keyword"),
                                     a.get("limit", 500))
    if name == "get_product_photo":
        return get_product_photo(a["url"], a.get("analyse_colour", True))
    if name == "analyse_photo_colour":
        res = fetch(a["image_url"], accept="image/*", check_robots=False)
        if res["state"] != "ok":
            return {"state": res["state"], "http_status": res["status"]}
        return analyse_image_bytes(res["body"])
    if name == "validate_product":
        return validate_product(a.get("record", {}))
    if name == "dedupe_products":
        return dedupe_products(a.get("items", []))
    if name == "check_product":
        return check_product(a["url"], a.get("previous"),
                             bool(a.get("analyse_photo")))
    if name == "check_batch":
        return check_batch(a.get("items", []), bool(a.get("force")),
                           a.get("limit"), a.get("interval_days", 2))
    if name == "due_models":
        return due_models(a.get("items", []), a.get("interval_days", 2))
    if name == "schema":
        return SCHEMA
    return {"error": f"unknown tool {name}"}


def send(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except Exception:
            continue
        method, rid = req.get("method"), req.get("id")
        if method == "initialize":
            send({"jsonrpc": "2.0", "id": rid, "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "shoe-collect-mcp", "version": "2.0.0"}}})
        elif method == "tools/list":
            send({"jsonrpc": "2.0", "id": rid, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            params = req.get("params", {})
            try:
                result = call(params.get("name"),
                              params.get("arguments", {}) or {})
                is_err = isinstance(result, dict) and set(result) == {"error"}
            except Exception as e:
                result = {"error": f"{type(e).__name__}: {e}"}
                is_err = True
            send({"jsonrpc": "2.0", "id": rid, "result": {
                "content": [{"type": "text",
                             "text": json.dumps(result, ensure_ascii=False)}],
                "structuredContent": result if isinstance(result, dict) else
                {"value": result},
                "isError": is_err}})
        elif rid is not None:
            send({"jsonrpc": "2.0", "id": rid, "result": {}})


if __name__ == "__main__":
    main()
