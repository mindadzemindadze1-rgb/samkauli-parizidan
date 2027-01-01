#!/usr/bin/env python3
"""Offline tests: parser/classifier fixtures + MCP protocol. No network."""
import json, subprocess, sys
from datetime import datetime, timedelta, timezone
from check_product import parse_page, classify, parse_price, is_due

fails = []
def eq(name, got, want):
    if got != want:
        fails.append(f"{name}: got {got!r} want {want!r}")
    else:
        print(f"ok {name} = {got!r}")

eq("price_eu", parse_price("1 299,00 €"), 1299.0)
eq("price_dot", parse_price("109.99"), 109.99)
eq("price_bad", parse_price("—"), None)

JSONLD = """<html><head><script type="application/ld+json">
{"@type":"Product","name":"Botte Nalia","sku":"49F6NLMB6L","offers":
{"@type":"Offer","price":"109.00","priceCurrency":"EUR",
"availability":"https://schema.org/InStock"}}</script></head>
<body><del>325,00 €</del> <span>-66%</span></body></html>"""
d = parse_page(JSONLD, "https://x.fr/p", "https://x.fr/p")
eq("jsonld_price", d["price"], 109.0)
eq("jsonld_old", d["old_price"], 325.0)
eq("jsonld_discount", d["discount_percent"], 66)
eq("jsonld_avail", d["availability"], "in_stock")
state, changes, action = classify(200, d, {"price_eur": 160, "discount_percent": 51})
eq("listed", state, "listed")
eq("price_down_change", "price_down" in changes, True)
eq("discount_changed", "discount_changed" in changes, True)
eq("update_action", action, "update")

# Discount lost: page now full price, no old price / badge.
FULL = """<script type="application/ld+json">{"@type":"Product","name":"X",
"offers":{"price":200,"priceCurrency":"EUR","availability":"InStock"}}</script>"""
d2 = parse_page(FULL, "https://x.fr/p", "https://x.fr/p")
state, changes, _ = classify(200, d2, {"price_eur": 100, "old_price_eur": 200})
eq("discount_lost", "discount_lost" in changes, True)
eq("price_up", "price_up" in changes, True)

SOLD = FULL.replace("InStock", "OutOfStock")
d3 = parse_page(SOLD, "https://x.fr/p", "https://x.fr/p")
state, changes, action = classify(200, d3, {"price_eur": 200, "availability": "in_stock"})
eq("sold_out", (state, action), ("sold_out", "mark_sold_out"))
eq("sold_out_change", "sold_out" in changes, True)

eq("removed_404", classify(404, {}, {})[0], "removed")
eq("removed_410", classify(410, {}, {})[0], "removed")
# Blocks must never look like removals.
for code in (401, 403, 429):
    eq(f"blocked_{code}", classify(code, {}, {}), ("blocked", [], "needs_browser_agent"))
eq("blocked_captcha", classify(200, {"captcha": True}, {})[0], "blocked")
eq("unreachable_503", classify(503, {}, {})[0], "unreachable")
# Soft-404 redirect with nothing readable: flag for browser, don't delete.
d4 = parse_page("<html><body>Chaussures femme</body></html>",
                "https://x.fr/chaussures", "https://x.fr/p/123")
eq("possibly_removed", classify(200, d4, {})[0], "possibly_removed")

now = datetime.now(timezone.utc)
eq("due_never", is_due(None), True)
eq("due_3d", is_due((now - timedelta(days=3)).isoformat()), True)
eq("not_due_1d", is_due((now - timedelta(days=1)).isoformat()), False)

# MCP protocol: initialize / tools/list / tools/call due_models (no network).
reqs = [
    {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
    {"jsonrpc": "2.0", "method": "notifications/initialized"},
    {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
    {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {
        "name": "due_models", "arguments": {"items": [
            {"number": 1, "url": "https://x.fr/a", "last_checked_at": None},
            {"number": 2, "url": "https://x.fr/b",
             "last_checked_at": (now - timedelta(hours=5)).isoformat()}]}}},
    {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {
        "name": "check_product", "arguments": {"url": "not-a-url"}}},
]
p = subprocess.run([sys.executable, "server.py"], input="\n".join(map(json.dumps, reqs)),
                   capture_output=True, text=True, cwd=".", timeout=30)
lines = [json.loads(l) for l in p.stdout.strip().splitlines()]
eq("mcp_server", lines[0]["result"]["serverInfo"]["name"], "shoe-monitor-mcp")
eq("mcp_tools", [t["name"] for t in lines[1]["result"]["tools"]],
   ["check_product", "check_batch", "due_models"])
due = json.loads(lines[2]["result"]["content"][0]["text"])
eq("mcp_due", (due["total"], due["due"], due["items"][0]["number"]), (2, 1, 1))
bad = json.loads(lines[3]["result"]["content"][0]["text"])
eq("mcp_invalid_url", bad["state"], "invalid_url")

print("\nFAILURES:", fails if fails else "none")
sys.exit(1 if fails else 0)
