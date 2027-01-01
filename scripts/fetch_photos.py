#!/usr/bin/env python3
"""Download shoe photos into the repo as photos/<shard>/<modelNo>.svg.

Why SVG: the GitHub connector snapshot push only accepts UTF-8 text
(<=2000 files, <=16 MiB per push), so binary JPGs cannot be pushed.
Each .svg is a thin wrapper embedding a 480px JPEG as base64; browsers
render it as a normal <img> and GitHub Pages serves it from the repo,
so cards no longer depend on Muse blob links (which 404 on the stale
public copy) or on store CDNs.

Sources, in order:
1. imageUrl in shoes/shoes-part*.json — exported by the artifact
   getCatalog action from the stored store-CDN photo URL (this was
   missing before, so only ~1.2k preserved URLs were known and the
   rest depended on slow og:image scraping).
2. --scrape N: og:image / JSON-LD image from the product page for
   blob-only models, newest first. Per-host: max 1 req/s, and a host
   that answers 403/429 is stopped for the rest of the run (no bypass).

Existing photos are never re-downloaded or rewritten (no duplication).
Prints a JSON summary; new file paths go to stdout list `new`.
"""
import argparse, base64, glob, html, io, json, os, re, sys, threading, time
import urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "ParisStylePhotoSync/1.0 (+https://mindadzemindadze1-rgb.github.io/samkauli-parizidan/)",
      "Accept-Language": "fr-FR,fr;q=0.9"}
BROWSER_UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36",
              "Accept-Language": "fr-FR,fr;q=0.9"}

def photo_path(no):
    return os.path.join(ROOT, "photos", str(no // 1000), f"{no}.svg")

def photo_rel(no):
    return f"photos/{no // 1000}/{no}.svg"

def load_rows():
    rows = []
    for f in sorted(glob.glob(os.path.join(ROOT, "shoes", "shoes-part*.json"))):
        rows += json.load(open(f))
    return sorted(rows, key=lambda r: -r["modelNo"])

def weserv(url, w=480):
    return ("https://images.weserv.nl/?url=" +
            urllib.parse.quote(re.sub(r"^https?://", "", url), safe="") +
            f"&w={w}&q=75&output=jpg")

def fetch_bytes(url, timeout=25):
    req = urllib.request.Request(url, headers=BROWSER_UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(600_000)

def save_svg(no, jpg):
    if len(jpg) < 800:
        return False
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(jpg)).convert("RGB")
        im.thumbnail((480, 480))
        buf = io.BytesIO(); im.save(buf, "JPEG", quality=75)
        jpg = buf.getvalue(); w, h = im.size
    except Exception:
        # No PIL re-encode: only keep an already-small JPEG, never a
        # raw original (one 781 KB outlier slipped in this way).
        if jpg[:3] != b"\xff\xd8\xff" or len(jpg) > 150_000:
            return False
        w, h = 480, 480
    b64 = base64.b64encode(jpg).decode()
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
           f'viewBox="0 0 {w} {h}"><image width="{w}" height="{h}" '
           f'href="data:image/jpeg;base64,{b64}"/></svg>')
    p = photo_path(no)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p):
        return False
    with open(p, "w") as f:
        f.write(svg)
    return True

def download_known(row):
    no = row["modelNo"]
    if os.path.exists(photo_path(no)) or not row.get("imageUrl"):
        return None
    for url in (weserv(row["imageUrl"]), row["imageUrl"]):
        try:
            if save_svg(no, fetch_bytes(url)):
                return photo_rel(no)
        except Exception:
            continue
    return None

OG_RES = [
    re.compile(r'property=["\']og:image(?::secure_url)?["\'][^>]+content=["\']([^"\']+)', re.I),
    re.compile(r'content=["\']([^"\']+)["\'][^>]+property=["\']og:image', re.I),
    re.compile(r'"image"\s*:\s*\[\s*"(https:[^"]+)"'),
    re.compile(r'"image"\s*:\s*"(https:[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"', re.I),
]

class HostGate:
    def __init__(self):
        self.lock = threading.Lock()
        self.last = {}
        self.stopped = set()
    def wait(self, host):
        with self.lock:
            if host in self.stopped:
                return False
            now = time.time()
            delay = max(0.0, self.last.get(host, 0) + 1.0 - now)
            self.last[host] = now + delay
        if delay:
            time.sleep(delay)
        return True
    def stop(self, host):
        with self.lock:
            self.stopped.add(host)

def scrape_one(row, gate):
    no = row["modelNo"]
    if os.path.exists(photo_path(no)):
        return None
    host = urllib.parse.urlparse(row["url"]).netloc
    if not gate.wait(host):
        return None
    try:
        req = urllib.request.Request(row["url"], headers=UA)
        with urllib.request.urlopen(req, timeout=20) as r:
            txt = r.read(800_000).decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            gate.stop(host)
        return None
    except Exception:
        return None
    img = None
    for rx in OG_RES:
        m = rx.search(txt)
        if m:
            img = html.unescape(m.group(1)).replace("\\/", "/")
            break
    if not img:
        return None
    img = urllib.parse.urljoin(row["url"], img)
    # fix double-host og values seen in the wild (host+host/path)
    img = re.sub(r"^(https://[^/]+)\1", r"\1", img)
    for url in (weserv(img), img):
        try:
            if save_svg(no, fetch_bytes(url)):
                return photo_rel(no)
        except Exception:
            continue
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scrape", type=int, default=0, help="also scrape og:image for N newest blob-only models")
    ap.add_argument("--workers", type=int, default=24)
    ap.add_argument("--offset", type=int, default=0)
    ap.add_argument("--known-limit", type=int, default=900, help="max known-imageUrl attempts per run")
    ap.add_argument("--max-new", type=int, default=450,
                    help="max new photo files per run: one GitHub push is capped at "
                         "2000 files / 16 MiB and the changed catalog JSON alone is ~6.5 MB, "
                         "so photos join each sync in bounded batches, newest first")
    args = ap.parse_args()
    rows = load_rows()
    new = []
    known = [r for r in rows if r.get("imageUrl") and not os.path.exists(photo_path(r["modelNo"]))][:min(args.known_limit, args.max_new)]
    with ThreadPoolExecutor(args.workers) as ex:
        for rel in ex.map(download_known, known):
            if rel:
                new.append(rel)
    scraped = 0
    if args.scrape and len(new) < args.max_new:
        gate = HostGate()
        todo = [r for r in rows if not r.get("imageUrl") and r.get("imageBlob")
                and not os.path.exists(photo_path(r["modelNo"]))][args.offset:args.offset+min(args.scrape, args.max_new-len(new))]
        with ThreadPoolExecutor(args.workers) as ex:
            for rel in ex.map(lambda r: scrape_one(r, gate), todo):
                if rel:
                    new.append(rel); scraped += 1
        print(f"stopped hosts (403/429): {sorted(gate.stopped)}", file=sys.stderr)
    have = len(glob.glob(os.path.join(ROOT, "photos", "*", "*.svg")))
    missing = sum(1 for r in rows if not os.path.exists(photo_path(r["modelNo"])))
    print(json.dumps({"new": sorted(new[:args.max_new]), "newCount": min(len(new), args.max_new),
                      "scrapedNew": scraped, "totalLocalPhotos": have,
                      "missingPhotos": missing,
                      "catalog": len(rows)}, ensure_ascii=False))

if __name__ == "__main__":
    main()
