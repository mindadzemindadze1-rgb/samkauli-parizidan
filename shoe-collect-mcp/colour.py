#!/usr/bin/env python3
"""Shoe colour recognition from a product photo, ignoring the background.

Method (the mechanism Natia approved 2027-01-01):
1. Decode + downscale the photo.
2. Drop transparent pixels and near-white / low-saturation bright pixels
   (the white studio background) — they never vote.
3. Also drop the dominant border colour when it is bright/neutral
   (off-white / light-grey studio backdrop), so it cannot win either.
4. Quantise the remaining pixels, weight by count, map each cluster to a
   colour family via HSV rules, and report the winning family, the palette,
   how much of the frame was background, and a confidence score.

A red shoe on white therefore classifies as red, never as white/black;
a black shoe classifies as black because its dark pixels are kept.
No network here except the optional fetch helper in extract.py.
"""
import colorsys
import io
from collections import Counter

FAMILIES = ["black", "white", "grey", "beige", "brown", "red", "burgundy",
            "pink", "orange", "yellow", "green", "blue", "navy", "purple",
            "metallic", "multicolour", "unknown"]


def rgb_to_family(r, g, b):
    """Map one RGB triple (0-255) to a shoe colour family."""
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    hue = h * 360
    if v < 0.13:
        return "black"
    if s < 0.10:
        if v > 0.92:
            return "white"
        if v > 0.72:
            return "grey" if abs(r - g) + abs(g - b) < 18 else "beige"
        if v < 0.30:
            return "black"
        return "grey"
    # warm neutrals: low saturation, warm hue -> beige / brown, not orange
    if hue < 55 and s < 0.38:
        return "beige" if v > 0.62 else "brown"
    if hue < 15 or hue >= 345:
        return "burgundy" if v < 0.48 else "red"
    if hue < 40:
        if v < 0.45 and s > 0.35:
            return "brown"
        return "orange"
    if hue < 70:
        return "yellow" if s > 0.35 else "beige"
    if hue < 165:
        return "green"
    if hue < 200:
        return "blue"
    if hue < 255:
        return "navy" if v < 0.45 else "blue"
    if hue < 290:
        return "purple"
    # 290-345 pink / magenta-red
    return "pink" if v > 0.55 or s < 0.55 else "burgundy"


def _is_background(r, g, b):
    """Near-white or very bright low-saturation pixel = studio backdrop."""
    mx, mn = max(r, g, b), min(r, g, b)
    return mn > 235 or (mn > 215 and mx - mn < 14)


def analyse_image_bytes(data, max_side=240):
    """Return colour analysis dict, or {error:...} if undecodable."""
    try:
        from PIL import Image
    except Exception as e:  # pragma: no cover
        return {"error": f"Pillow unavailable: {e}", "family": "unknown"}
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as e:
        return {"error": f"undecodable image: {type(e).__name__}: {e}",
                "family": "unknown"}
    orig_size = img.size
    img = img.convert("RGBA")
    img.thumbnail((max_side, max_side))
    w, h = img.size
    pixels = list(img.getdata())

    # Border colour (backdrop estimate): quantised edge pixels.
    edge = []
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if 0 <= x < w:
                edge.append(pixels[y * w + x])
    for x in range(w):
        for y in (0, 1, h - 2, h - 1):
            if 0 <= y < h:
                edge.append(pixels[y * w + x])
    edge_q = Counter((r // 16 * 16, g // 16 * 16, b // 16 * 16)
                     for r, g, b, a in edge if a > 200)
    backdrop = None
    if edge_q:
        (br, bg, bb), n = edge_q.most_common(1)[0]
        # Only treat border as backdrop when bright/neutral; a dark border
        # may be the shoe itself filling the frame.
        if n / max(len(edge), 1) > 0.45 and min(br, bg, bb) > 190:
            backdrop = (br, bg, bb)

    total = kept = bg_count = 0
    clusters = Counter()
    family_votes = Counter()
    for r, g, b, a in pixels:
        if a < 40:
            bg_count += 1
            continue
        total += 1
        if _is_background(r, g, b):
            bg_count += 1
            continue
        if backdrop and max(abs(r - backdrop[0]), abs(g - backdrop[1]),
                            abs(b - backdrop[2])) <= 22:
            bg_count += 1
            continue
        kept += 1
        q = (r // 24 * 24 + 12, g // 24 * 24 + 12, b // 24 * 24 + 12)
        clusters[q] += 1
        family_votes[rgb_to_family(r, g, b)] += 1

    if kept == 0:
        return {"family": "white" if bg_count else "unknown",
                "confidence": 0.3, "background_share": 1.0,
                "palette": [], "image_size": list(orig_size),
                "note": "no non-background pixels found"}

    ranked = family_votes.most_common()
    top_family, top_n = ranked[0]
    share = top_n / kept
    second_share = ranked[1][1] / kept if len(ranked) > 1 else 0.0
    # Genuinely multicolour only when no family dominates and several
    # saturated families each hold a real share.
    strong = [f for f, n in ranked if n / kept >= 0.16
              and f not in ("black", "white", "grey", "beige", "brown")]
    family = top_family
    if share < 0.42 and len(strong) >= 3:
        family = "multicolour"
    confidence = round(min(0.98, 0.45 + 0.55 * share
                           - 0.25 * max(0.0, second_share - 0.25)), 3)
    palette = [{"rgb": list(rgb), "hex": "#%02x%02x%02x" % rgb,
                "family": rgb_to_family(*rgb),
                "share": round(n / kept, 3)}
               for rgb, n in clusters.most_common(6)]
    return {
        "family": family,
        "dominant_family": top_family,
        "dominant_share": round(share, 3),
        "family_shares": {f: round(n / kept, 3) for f, n in ranked[:6]},
        "palette": palette,
        "background_share": round(bg_count / max(total + bg_count, 1), 3),
        "confidence": confidence,
        "image_size": list(orig_size),
        "method": "photo pixels, white/bright backdrop ignored",
    }


# French / English store colour words -> family. Text is a cross-check;
# the photo wins when they disagree (store text caused the mixed filters).
TEXT_COLOURS = [
    ("burgundy", ["bordeaux", "bourgogne", "lie de vin", "burgundy", "grenat"]),
    ("red", ["rouge", "red", "cerise", "corail foncé", "écarlate", "ecarlate"]),
    ("pink", ["rose", "pink", "fuchsia", "poudré", "poudre", "blush", "nude rosé"]),
    ("orange", ["orange", "abricot", "corail", "terracotta", "rouille"]),
    ("yellow", ["jaune", "yellow", "moutarde", "safran", "citron"]),
    ("green", ["vert", "green", "kaki", "olive", "émeraude", "emeraude", "menthe", "sauge"]),
    ("navy", ["marine", "navy", "bleu nuit", "midnight"]),
    ("blue", ["bleu", "blue", "azur", "denim", "ciel", "turquoise", "pétrole", "petrole"]),
    ("purple", ["violet", "purple", "prune", "lilas", "lavande", "aubergine"]),
    ("metallic", ["doré", "dore", "gold", "argenté", "argente", "silver",
                  "métallisé", "metallise", "bronze", "cuivré", "cuivre", "platine"]),
    ("black", ["noir", "black", "onyx", "ébène", "ebene"]),
    ("white", ["blanc", "white", "ivoire", "crème", "creme", "craie", "optique"]),
    ("grey", ["gris", "grey", "gray", "anthracite", "ardoise", "taupe gris"]),
    ("beige", ["beige", "sable", "nude", "camel clair", "écru", "ecru",
              "naturel", "vanille", "champagne", "taupe", "greige"]),
    ("brown", ["marron", "brown", "cognac", "camel", "chocolat", "café", "cafe",
               "noisette", "fauve", "tan", "moka", "brun"]),
    ("multicolour", ["multicolore", "multi", "imprimé", "imprime", "léopard",
                     "leopard", "python", "zèbre", "zebre", "fleurs", "rayé", "raye"]),
]


def colour_from_text(text):
    """First matching store colour word -> family, else None.
    Longest phrases first so 'bleu nuit' beats 'bleu', 'camel clair' beats 'camel'."""
    if not text:
        return None
    t = " " + str(text).lower() + " "
    hits = []
    for family, words in TEXT_COLOURS:
        for w in words:
            if w in t:
                hits.append((len(w), family, w))
    if not hits:
        return None
    hits.sort(reverse=True)
    return {"family": hits[0][1], "matched_word": hits[0][2]}
