#!/usr/bin/env python3
"""Minimal MCP server (stdio, JSON-RPC 2.0) exposing get_product_photo.
Run: python3 server.py  |  Tools: get_product_photo{url, download_to?}"""
import json, sys
from fetch_photo import get_photo
def send(o): sys.stdout.write(json.dumps(o)+"\n"); sys.stdout.flush()
for line in sys.stdin:
    try: req=json.loads(line)
    except: continue
    m=req.get("method"); i=req.get("id")
    if m=="initialize":
        send({"jsonrpc":"2.0","id":i,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"shoe-photo-mcp","version":"1.0.0"}}})
    elif m=="tools/list":
        send({"jsonrpc":"2.0","id":i,"result":{"tools":[{"name":"get_product_photo","description":"Given a public product URL, return its real photo URL/file via og:image, JSON-LD or img srcset. No login/paywall bypass.","inputSchema":{"type":"object","properties":{"url":{"type":"string"},"download_to":{"type":"string"}},"required":["url"]}}]}})
    elif m=="tools/call":
        a=req.get("params",{}).get("arguments",{})
        try: r=get_photo(a["url"], a.get("download_to"))
        except Exception as e: r={"error":f"{type(e).__name__}: {e}"}
        send({"jsonrpc":"2.0","id":i,"result":{"content":[{"type":"text","text":json.dumps(r,ensure_ascii=False)}]}})
    elif i is not None:
        send({"jsonrpc":"2.0","id":i,"result":{}})
