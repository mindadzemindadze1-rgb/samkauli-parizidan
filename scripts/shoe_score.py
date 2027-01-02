#!/usr/bin/env python3
"""Paris Style shoe scoring, shared by sync_shoes.py once approved.

Stage 1 autoScore 0-50 from catalogue fields (brand 15 + price band 15
+ discount 8 + season-by-category 7 + sizes 5). Missing discount/sizes
are neutral, never a penalty (only 27%/28% of catalogue has them).
Stage 2 manual overlay 0-50: rarity 25 + visual 15 + live check 10.
totalScore = autoScore + manual, max 100. rarity == 0 means the exact
model is sold in Georgia: never post, whatever the total.
Only women's non-sport models with a photo are candidates; others
get no score (None) so the site shows no badge for them.
"""
import json, os, re
from datetime import date

GEL = 2 * 2.7686 * 1.18  # EUR -> final GEL (+100% + 18% customs)

TIER_A = {"carel", "bobbies", "ganni", "isabel marant", "roger vivier",
          "saint laurent", "jimmy choo", "manolo blahnik", "gianvito rossi",
          "aquazzura", "stuart weitzman", "repetto", "annabel winship",
          "chatelles", "golden goose", "autry", "veja", "axel arigato",
          "maison margiela", "bottega veneta", "prada", "gucci",
          "balenciaga", "versace", "ferragamo", "hermès", "louis vuitton",
          "dolce & gabbana", "christian louboutin", "loro piana"}
TIER_B = {"calvin klein", "guess", "michael kors", "tommy hilfiger",
          "lacoste", "birkenstock", "new balance", "ugg", "church's",
          "j.m. weston", "garrice lab"}
TIER_C = {"eram", "andré", "andre", "jonak", "finsbury", "san marina",
          "cosmoparis", "bocage", "minelli", "solaia", "caprice"}
IN_GEORGIA = {"nike", "adidas", "adidas originals", "adidas sportswear",
              "jordan", "vans", "converse", "puma", "asics", "geox",
              "ecco", "zara", "mango", "havaianas", "salomon", "saucony"}

def norm_brand(b):
    b = (b or "").strip().lower()
    return re.sub(r"\s+(chaussures|shoes|sportswear)$", "", b)

def brand_pts(b):
    b = norm_brand(b)
    if b in TIER_A: return 15
    if b in TIER_B: return 11
    if b in TIER_C: return 8
    if b in IN_GEORGIA: return 3
    return 5

def price_pts(eur):
    if not eur: return 3
    gel = eur * GEL
    if 300 <= gel <= 900: return 15
    if 900 < gel <= 1500: return 12
    if 190 <= gel < 300: return 8
    if 1500 < gel <= 2500: return 7
    return 3

def discount_pts(p):
    d = p.get("discountPct")
    if not d: return 4
    if d >= 40: return 8
    if d >= 30: return 7
    if d >= 20: return 5
    return 3

def season_pts(cat, month):
    winter = month in (11, 12, 1, 2)
    spring = month in (3, 4, 5)
    table = {
        True:  {"boots": 7, "heels": 5, "ballet": 5, "low": 5, "open": 0, "sport": 2, "other": 2},
        False: {"boots": 3, "heels": 6, "ballet": 7, "low": 6, "open": 7 if spring else 6, "sport": 2, "other": 2},
    }
    return table[winter].get(cat, 2)

def sizes_pts(p):
    s = p.get("sizes")
    if not s: return 2
    n = len([x for x in str(s).split(",") if x.strip()])
    return 5 if n >= 5 else 4 if n >= 3 else 2 if n == 2 else 0

def is_candidate(p):
    return (p.get("gender") == "women" and p.get("category") != "sport"
            and bool(p.get("imageUrl") or p.get("imageBlob")))

def auto_score(p, month=None):
    if not is_candidate(p):
        return None
    month = month or date.today().month
    return (brand_pts(p.get("brand")) + price_pts(p.get("priceEur"))
            + discount_pts(p) + season_pts(p.get("category"), month)
            + sizes_pts(p))

def load_overlay(path):
    """Return {modelNo(int): entry}; missing/corrupt file -> {} (never crash sync)."""
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return {int(k): v for k, v in (data.get("models") or {}).items()}
    except Exception:
        return {}

def apply_scores(p, overlay, month=None):
    """Mutate product dict in place with score fields for the site JSON."""
    auto = auto_score(p, month)
    if auto is None:
        return p
    p["autoScore"] = auto
    entry = overlay.get(p.get("modelNo"))
    if entry:
        manual = sum(int(entry.get(k) or 0) for k in ("rarity", "visual", "live"))
        p["manualScore"] = manual
        p["totalScore"] = auto + manual
        if entry.get("rarity") is not None:
            p["rarity"] = int(entry["rarity"])
        if entry.get("postedAt"):
            p["postedAt"] = entry["postedAt"]
        p["marked"] = True
    return p

if __name__ == "__main__":
    # Self-test on synthetic rows only (no catalogue access).
    base = {"modelNo": 1, "brand": "Carel", "category": "ballet",
            "gender": "women", "imageUrl": "x", "priceEur": 100,
            "discountPct": 40, "sizes": "36,37,38,39,40"}
    assert auto_score(base, month=1) == 15 + 15 + 8 + 5 + 5
    assert auto_score({**base, "gender": "men"}, month=1) is None
    assert auto_score({**base, "category": "sport"}, month=1) is None
    p = apply_scores(dict(base), {1: {"rarity": 25, "visual": 15, "live": 10}}, month=1)
    assert p["totalScore"] == 98 and p["marked"] is True
    print("shoe_score self-test OK")
