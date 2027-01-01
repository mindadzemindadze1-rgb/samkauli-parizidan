#!/usr/bin/env python3
"""Minimal MCP server (stdio, JSON-RPC 2.0) for shoe-model monitoring.
Run: python3 server.py
Tools: check_product, check_batch, due_models"""
import json, sys
from check_product import check_product, check_batch, is_due

TOOLS = [
    {"name": "check_product",
     "description": "Check one public shoe product page: still listed, current price, old price, discount %, sold out/removed/blocked, and changes vs the catalog row. No login/CAPTCHA bypass; blocks return state=blocked for the browser agent.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"},
         "previous": {"type": "object", "description": "Catalog row: {number, price_eur, old_price_eur, discount_percent, availability, last_checked_at}"}},
         "required": ["url"]}},
    {"name": "check_batch",
     "description": "Check every due model (last checked >= interval_days ago, default 2) sequentially, 1 req/sec/host. Returns per-model results, summary by state, changed models and artifact_updates to apply to the site (keep model numbers stable).",
     "inputSchema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object"}},
         "force": {"type": "boolean"}, "limit": {"type": "integer"},
         "interval_days": {"type": "number"}},
         "required": ["items"]}},
    {"name": "due_models",
     "description": "Filter catalog rows to those due for a re-check (never checked, or last_checked_at older than interval_days, default 2). No network.",
     "inputSchema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object"}},
         "interval_days": {"type": "number"}},
         "required": ["items"]}},
]


def send(o):
    sys.stdout.write(json.dumps(o, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def call(name, a):
    if name == "check_product":
        return check_product(a["url"], a.get("previous"))
    if name == "check_batch":
        return check_batch(a.get("items", []), force=bool(a.get("force")),
                           limit=a.get("limit"), interval_days=a.get("interval_days", 2))
    if name == "due_models":
        items = a.get("items", [])
        due = [i for i in items if is_due(i.get("last_checked_at"), a.get("interval_days", 2))]
        return {"total": len(items), "due": len(due), "items": due}
    return {"error": f"unknown tool {name}"}


for line in sys.stdin:
    try:
        req = json.loads(line)
    except Exception:
        continue
    m, i = req.get("method"), req.get("id")
    if m == "initialize":
        send({"jsonrpc": "2.0", "id": i, "result": {
            "protocolVersion": "2024-11-05", "capabilities": {"tools": {}},
            "serverInfo": {"name": "shoe-monitor-mcp", "version": "1.0.0"}}})
    elif m == "tools/list":
        send({"jsonrpc": "2.0", "id": i, "result": {"tools": TOOLS}})
    elif m == "tools/call":
        p = req.get("params", {})
        try:
            r = call(p.get("name"), p.get("arguments", {}) or {})
            is_err = isinstance(r, dict) and "error" in r and len(r) == 1
        except Exception as e:
            r, is_err = {"error": f"{type(e).__name__}: {e}"}, True
        send({"jsonrpc": "2.0", "id": i, "result": {
            "content": [{"type": "text", "text": json.dumps(r, ensure_ascii=False)}],
            "isError": is_err}})
    elif i is not None:
        send({"jsonrpc": "2.0", "id": i, "result": {}})
