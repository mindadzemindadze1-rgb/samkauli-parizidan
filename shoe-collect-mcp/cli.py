#!/usr/bin/env python3
"""CLI for the unified shoe MCP core.
  python3 cli.py scrape <url> [--photo] [--store NAME]
  python3 cli.py map <site_url> [--keyword WORD] [--limit N]
  python3 cli.py crawl <listing_url> [--pages N] [--items N] [--extract]
  python3 cli.py photo <url>
  python3 cli.py check <url>"""
import argparse
import json
import sys

from crawl import check_product, crawl_listing, discover_sitemap_urls, get_product_photo
from extract import extract_product


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scrape"); s.add_argument("url")
    s.add_argument("--photo", action="store_true"); s.add_argument("--store")
    m = sub.add_parser("map"); m.add_argument("url")
    m.add_argument("--keyword"); m.add_argument("--limit", type=int, default=500)
    c = sub.add_parser("crawl"); c.add_argument("url")
    c.add_argument("--pages", type=int, default=10)
    c.add_argument("--items", type=int, default=200)
    c.add_argument("--extract", action="store_true")
    p = sub.add_parser("photo"); p.add_argument("url")
    k = sub.add_parser("check"); k.add_argument("url")
    a = ap.parse_args()
    if a.cmd == "scrape":
        out = extract_product(a.url, a.photo, a.store)
    elif a.cmd == "map":
        out = discover_sitemap_urls(a.url, a.keyword, a.limit)
    elif a.cmd == "crawl":
        out = crawl_listing(a.url, a.pages, a.items, a.extract)
    elif a.cmd == "photo":
        out = get_product_photo(a.url)
    else:
        out = check_product(a.url)
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
    print()


if __name__ == "__main__":
    main()
