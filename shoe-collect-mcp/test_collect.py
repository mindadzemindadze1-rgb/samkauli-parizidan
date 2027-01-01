#!/usr/bin/env python3
"""Offline tests for the unified shoe MCP. Run: python3 test_collect.py"""
import io
import json
import subprocess
import sys

from PIL import Image, ImageDraw

from colour import analyse_image_bytes, colour_from_text, rgb_to_family
from crawl import _sitemap_urls, due_models, listing_links, next_page_url
from extract import (canonical_url, dedupe_products, extract_product_html,
                     validate_product)

PASS = FAIL = 0


def check(label, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ok  {label}")
    else:
        FAIL += 1
        print(f"FAIL  {label} {extra}")


def shoe_png(rgb, bg=(255, 255, 255)):
    img = Image.new("RGB", (400, 300), bg)
    d = ImageDraw.Draw(img)
    d.polygon([(60, 200), (340, 200), (340, 240), (60, 240)], fill=rgb)
    d.rectangle([60, 120, 130, 240], fill=rgb)  # heel block
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


print("== colour from photo, white background ignored ==")
red = analyse_image_bytes(shoe_png((200, 20, 25)))
check("red shoe on white -> red", red["family"] == "red", red)
check("background share reported", red["background_share"] > 0.4, red)
black = analyse_image_bytes(shoe_png((15, 15, 18)))
check("black shoe -> black (not mixed into red)", black["family"] == "black", black)
beige = analyse_image_bytes(shoe_png((205, 180, 150)))
check("beige shoe -> beige", beige["family"] == "beige", beige)
navy = analyse_image_bytes(shoe_png((20, 30, 90)))
check("navy shoe -> navy", navy["family"] == "navy", navy)
check("rgb burgundy", rgb_to_family(110, 15, 30) == "burgundy")
check("text bleu nuit beats bleu",
      colour_from_text("Escarpins bleu nuit")["family"] == "navy")
check("text noir", colour_from_text("Bottes noir cuir")["family"] == "black")
check("text bordeaux", colour_from_text("bordeaux")["family"] == "burgundy")

PRODUCT_HTML = """
<html><head><title>Escarpins cuir rouge - Marque</title>
<meta property="og:title" content="Escarpins en cuir rouge">
<meta property="og:image" content="https://cdn.example.fr/red.jpg">
<script type="application/ld+json">{"@context":"https://schema.org",
"@graph":[{"@type":"Organization","name":"Shop"},
{"@type":["Product"],"name":"Escarpins cuir rouge","brand":{"@type":"Brand","name":"Carel"},
"sku":"ABC123","color":"Rouge","material":"Cuir",
"image":["https://cdn.example.fr/red.jpg","https://cdn.example.fr/red2.jpg"],
"offers":{"@type":"Offer","price":"149.00","priceCurrency":"EUR",
"availability":"https://schema.org/InStock"}}]}</script></head>
<body><h1>Escarpins cuir rouge</h1>
<p><del>249,00 €</del> 149,00 € <span>-40%</span></p>
<p>Hauteur du talon : 8,5 cm. Matière : cuir lisse.</p>
<p>Pointure : 36 37 38 38,5 39 40 41</p>
<img srcset="https://cdn.example.fr/red-small.jpg 300w, https://cdn.example.fr/red-big.jpg 1200w">
</body></html>"""

print("== deep extraction ==")
r = extract_product_html(PRODUCT_HTML, "https://shop.example.fr/escarpins-rouge.html?utm_source=x")
check("name from json-ld", r["name"] == "Escarpins cuir rouge", r["name"])
check("brand", r["brand"] == "Carel")
check("price", r["price_eur"] == 149.0, r["price_eur"])
check("old price from del", r["old_price_eur"] == 249.0)
check("discount", r["discount_percent"] == 40)
check("availability", r["availability"] == "in_stock")
check("sizes incl 38.5", "38.5" in r["sizes_eu"] and "41" in r["sizes_eu"], r["sizes_eu"])
check("heel cm", r["heel_cm"] == 8.5, r["heel_cm"])
check("material leather", "leather" in r["materials"], r["materials"])
check("colour text red", r["colour_family"] == "red")
check("category heels", r["category"] == "heels")
check("images deduped, srcset largest kept",
      any("red-big" in i["url"] for i in r["images"]), r["images"])
check("canonical strips utm", "utm" not in r["canonical_url"])
check("quality accept", r["quality"]["verdict"] == "accept", r["quality"])
check("provenance present", r["provenance"]["price_eur"] is not None)

STALE_HTML = PRODUCT_HTML.replace('"price":"149.00"', '"price":"249.00"')
r2 = extract_product_html(STALE_HTML, "https://shop.example.fr/x.html")
check("visible price wins over stale json-ld", r2["price_eur"] == 149.0, r2["price_eur"])
check("divergence recorded", r2["price_divergence"] is not None)

print("== validation / dedupe ==")
bad = validate_product({"name": None, "price_eur": None})
check("empty record rejected", bad["verdict"] == "reject", bad)
a = dict(r, number=7)
b = dict(r, number=None, images=[{"url": "https://cdn.example.fr/extra.jpg",
                                  "source": "img"}])
d = dedupe_products([a, b])
check("dedupe merges same product", d["unique"] == 1 and d["duplicates_merged"] == 1, d)
check("number preserved", d["items"][0].get("number") == 7)
check("images unioned", any("extra" in i["url"] for i in d["items"][0]["images"]))
check("canonical_url tracking", canonical_url("https://x.fr/p/?gclid=1&a=2")
      == "https://x.fr/p?a=2")

print("== listing / pagination / sitemap ==")
LISTING = """<html><body>
<a href="/chaussures/escarpins-rouge-12345.html">Escarpins</a>
<a href="/chaussures/bottes-noir-67890.html">Bottes</a>
<a href="/panier">Panier</a><a href="/aide">Aide</a>
<link rel="next" href="/chaussures?page=2"></body></html>"""
links = listing_links(LISTING, "https://shop.example.fr/chaussures")
check("listing finds 2 products, skips cart/help", len(links) == 2, links)
check("next page rel=next",
      next_page_url(LISTING, "https://shop.example.fr/chaussures")
      == "https://shop.example.fr/chaussures?page=2")
check("next page param increment",
      next_page_url("<html></html>", "https://shop.example.fr/c?page=3")
      == "https://shop.example.fr/c?page=4")
urls, subs = _sitemap_urls(
    '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    "<url><loc>https://x.fr/chaussures/a.html</loc></url></urlset>")
check("sitemap urlset parsed", urls == ["https://x.fr/chaussures/a.html"], urls)
urls, subs = _sitemap_urls(
    '<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    "<sitemap><loc>https://x.fr/sitemap-1.xml</loc></sitemap></sitemapindex>")
check("sitemap index parsed", subs == ["https://x.fr/sitemap-1.xml"], subs)

print("== monitor due logic ==")
due = due_models([{"number": 1, "last_checked_at": None},
                  {"number": 2, "last_checked_at": "2999-01-01T00:00:00+00:00"}])
check("never-checked due, future not", due["due"] == 1, due)

print("== MCP protocol ==")
proc = subprocess.run(
    [sys.executable, "server.py"],
    input="\n".join(json.dumps(x) for x in [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
        {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {
            "name": "schema", "arguments": {}}},
        {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {
            "name": "due_models", "arguments": {
                "items": [{"number": 1, "last_checked_at": None}]}}},
    ]) + "\n", capture_output=True, text=True, timeout=30,
    cwd=__file__.rsplit("/", 1)[0])
lines = [json.loads(x) for x in proc.stdout.strip().splitlines()]
check("initialize names unified server",
      lines[0]["result"]["serverInfo"]["name"] == "shoe-collect-mcp")
names = [t["name"] for t in lines[1]["result"]["tools"]]
check("11 unified tools", len(names) == 11, names)
check("monitor+photo merged in",
      {"check_product", "check_batch", "get_product_photo",
       "scrape_product", "crawl_listing", "map_site"} <= set(names), names)
check("structuredContent returned",
      "record_fields" in lines[2]["result"]["structuredContent"])
check("due_models via MCP",
      lines[3]["result"]["structuredContent"]["due"] == 1)

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
