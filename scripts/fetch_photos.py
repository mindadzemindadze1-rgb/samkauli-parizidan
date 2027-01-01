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

def fetch_bytes(url, timeout=8):
    req = urllib.request.Request(url, headers=BROWSER_UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(1_500_000)

def save_svg(no, jpg):
    if len(jpg) < 800:
        return False
    try:
        from PIL import Image
        probe = Image.open(io.BytesIO(jpg))
        if probe.format == "JPEG" and max(probe.size) <= 480 and len(jpg) <= 150_000:
            w, h = probe.size  # already a small JPEG (weserv): no re-encode
        else:
            im = probe.convert("RGB")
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
    tmp = f"{p}.tmp{os.getpid()}-{threading.get_ident()}"
    with open(tmp, "w") as f:
        f.write(svg)
    try:
        os.link(tmp, p)  # atomic, fails if a concurrent run won
    except FileExistsError:
        os.unlink(tmp)
        return False
    os.unlink(tmp)
    return True

FAIL_FILE = os.path.join(ROOT, "scripts", ".photo-failures.json")
_fail_lock = threading.Lock()
_failures = {}
def load_failures():
    global _failures
    try:
        _failures = {int(k): v for k, v in json.load(open(FAIL_FILE)).items()}
    except Exception:
        _failures = {}
    return _failures
def save_failures():
    try:
        tmp = FAIL_FILE + f".tmp{os.getpid()}"
        json.dump(_failures, open(tmp, "w"))
        os.replace(tmp, FAIL_FILE)
    except Exception:
        pass
def record_failure(no):
    with _fail_lock:
        _failures[no] = int(time.time())
def recently_failed(no, hours=12):
    return time.time() - _failures.get(no, 0) < hours * 3600
def interleave_by_host(rows, key):
    from collections import OrderedDict, deque
    groups = OrderedDict()
    for r in rows:
        groups.setdefault(urllib.parse.urlparse(key(r)).netloc, deque()).append(r)
    out = []
    while groups:
        for host in list(groups):
            out.append(groups[host].popleft())
            if not groups[host]:
                del groups[host]
    return out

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
    record_failure(no)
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
        with urllib.request.urlopen(req, timeout=12) as r:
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
    ap.add_argument("--scrape", type=int, default=0, help="also scrape og:image for up to N models without imageUrl")
    ap.add_argument("--workers", type=int, default=48)
    ap.add_argument("--offset", type=int, default=0)
    ap.add_argument("--known-limit", type=int, default=30000, help="max known-imageUrl attempts per run")
    ap.add_argument("--max-new", type=int, default=6000,
                    help="max new photo files per run (git deploy-key push has no "
                         "connector 2000-file/16MiB cap)")
    args = ap.parse_args()
    rows = load_rows()
    load_failures()
    new = []
    attempted = 0
    # Chunked attempts: failures among the newest models must not block
    # older ones (previously only the first max_new newest were tried,
    # so blocked hosts at the top stalled the whole backlog).
    known = interleave_by_host([r for r in rows if r.get("imageUrl") and not recently_failed(r["modelNo"])
                                and not os.path.exists(photo_path(r["modelNo"]))], lambda r: r["imageUrl"])[:args.known_limit]
    with ThreadPoolExecutor(args.workers) as ex:
        for i in range(0, len(known), 600):
            if len(new) >= args.max_new:
                break
            chunk = known[i:i+600]
            attempted += len(chunk)
            for rel in ex.map(download_known, chunk):
                if rel:
                    new.append(rel)
            save_failures()
            print(f"known chunk attempted={attempted} new={len(new)}", file=sys.stderr, flush=True)
    scraped = 0
    scrape_attempted = 0
    if args.scrape and len(new) < args.max_new:
        gate = HostGate()
        todo = interleave_by_host([r for r in rows if not r.get("imageUrl") and not recently_failed(r["modelNo"])
                                   and not os.path.exists(photo_path(r["modelNo"]))], lambda r: r.get("url") or "")[args.offset:args.offset+args.scrape]
        with ThreadPoolExecutor(args.workers) as ex:
            for i in range(0, len(todo), 300):
                if len(new) >= args.max_new:
                    break
                chunk = todo[i:i+300]
                scrape_attempted += len(chunk)
                for r, rel in zip(chunk, ex.map(lambda r: scrape_one(r, gate), chunk)):
                    if rel:
                        new.append(rel); scraped += 1
                    else:
                        record_failure(r["modelNo"])
                save_failures()
                print(f"scrape chunk attempted={scrape_attempted} scraped={scraped}", file=sys.stderr, flush=True)
        print(f"stopped hosts (403/429): {sorted(gate.stopped)}", file=sys.stderr)
    have = len(glob.glob(os.path.join(ROOT, "photos", "*", "*.svg")))
    missing = sum(1 for r in rows if not os.path.exists(photo_path(r["modelNo"])))
    print(json.dumps({"new": sorted(new), "newCount": len(new),
                      "attempted": attempted, "scrapeAttempted": scrape_attempted,
                      "scrapedNew": scraped, "totalLocalPhotos": have,
                      "missingPhotos": missing,
                      "catalog": len(rows)}, ensure_ascii=False))

if __name__ == "__main__":
    main()
