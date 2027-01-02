#!/usr/bin/env python3
"""Regenerate GitHub Pages shoe data from artifact export chunks.

Input: directory with chunk*.json (lists of getCatalog products) and optional
summary.json. Existing shoes/*.json imageUrl values are preserved by URL/modelNo
(artifact export carries blob photo references, not store image URLs).
Only files whose content changes are rewritten; prints changed paths.
"""
import json, glob, os, re, sys, hashlib, html
from collections import Counter
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPORT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/workspace/github-sync-export')
BLOB_BASE = 'https://muse.ai/s/p-exsac-melebis-shida-saiti-parizidan-ul7bhxkxsaxpvm/5ewp7q2J_W5dVuRDJMA1d3hGVUKOcywCmQzPnQ0I7QE/blobs/'
CATS = [('all','ყველა'),('heels','მაღალქუსლიანი'),('boots','ჩექმა და ბოტილიონი'),('low','დაბალი'),('sport','სპორტული'),('open','ღია'),('ballet','ბალეტკა და მოკასინი'),('other','სხვა')]
COLOURS = [('all','ყველა ფერი','#fff'),('black','შავი','#111'),('white','თეთრი','#fff'),('beige','ბეჟი / ნიუდი','#d9c3a5'),('brown','ყავისფერი','#7b4a2b'),('grey','ნაცრისფერი','#888'),('red','წითელი','#c00'),('pink','ვარდისფერი','#f2a7bb'),('orange','ნარინჯისფერი','#e67e22'),('yellow','ყვითელი','#f1c40f'),('green','მწვანე','#2e7d32'),('blue','ლურჯი','#2456a6'),('purple','იისფერი','#7d3c98'),('metallic','მეტალიკი','#c0c0c0'),('multicolor','მრავალფერიანი','linear-gradient(90deg,red,orange,yellow,green,blue)'),('unknown','ფერი არ წერია','#ddd')]
FIELDS = ['modelNo','brand','name','category','color','colorGroup','colorLabel','sizes','priceEur','oldPriceEur','discountPct','heelCm','store','url','imageUrl','imageBlob','gender','autoScore','totalScore','manualScore','rarity','marked','postedAt']
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
from shoe_score import load_overlay, apply_scores

GENDERS = [('all','ყველა'),('women','ქალი'),('men','კაცი'),('girl','გოგო'),('boy','ბიჭი')]
def classify_gender(p):
    if p.get('gender') in ('women','men','girl','boy'): return p['gender']
    t = ((p.get('name') or '')+' '+(p.get('url') or '')+' '+(p.get('store') or '')).lower()
    if re.search(r'garçon|garcon|\bboys?\b|junge|bambino|niño', t): return 'boy'
    if re.search(r'\bfille\b|\bgirls?\b|mädchen|bambina|niña', t): return 'girl'
    if re.search(r'\bhommes?\b|\bmens?\b|\bman\b|herren|uomo|hombre', t): return 'men'
    if re.search(r'enfant|junior|\bkids?\b|bébé|bebe|baby', t): return 'girl'
    return 'women'

def load_old():
    by_url, by_no = {}, {}
    for f in glob.glob(os.path.join(ROOT,'shoes','shoes-part*.json')):
        for p in json.load(open(f)):
            if p.get('imageUrl'):
                by_url[p.get('url')] = p['imageUrl']; by_no[p.get('modelNo')] = p['imageUrl']
    return by_url, by_no

def norm(p, by_url, by_no):
    q = {}
    for k in FIELDS:
        v = p.get(k)
        if k == 'imageBlob' and not v and p.get('image'):
            v = re.sub(r'^\./blobs/', '', p['image'])
        if k == 'imageUrl' and not v:
            v = by_url.get(p.get('url')) or by_no.get(p.get('modelNo'))
        if v not in (None, '', []):
            q[k] = v
    q.setdefault('colorGroup','unknown'); q.setdefault('colorLabel','ფერი არ წერია'); q['gender']=classify_gender(p)
    return q

def write_if_changed(path, text, changed):
    old = open(path).read() if os.path.exists(path) else None
    if old != text:
        open(path,'w').write(text); changed.append(os.path.relpath(path, ROOT))

def thumb(u): return 'https://images.weserv.nl/?url=' + quote(re.sub(r'^https?://','',u), safe='') + '&w=320&q=70&output=jpg'
def esc(s): return html.escape(str(s if s is not None else ''), quote=True)
def card(p, i):
    srcs = [f"photos/{p['modelNo']//1000}/{p['modelNo']}.svg"]
    if p.get('imageUrl'): srcs += [thumb(p['imageUrl']), p['imageUrl']]
    if p.get('imageBlob'):
        b = p['imageBlob'] if p['imageBlob'].startswith('http') else BLOB_BASE + p['imageBlob']
        srcs += [b, thumb(b)]
    srcs = list(dict.fromkeys(srcs))
    img = (f'<img src="{esc(srcs[0])}" data-srcs="{esc(chr(10).join(srcs[1:]))}" alt="{esc((p.get("brand") or "")+" "+(p.get("name") or ""))}" '
           f'loading="{"eager" if i<6 else "lazy"}" decoding="async" referrerpolicy="no-referrer" onerror="__imgErr(this)">') if srcs else '<div class="noimg">ფოტო არ არის</div>'
    cat = dict(CATS).get(p.get('category'), p.get('category') or '')
    heel = f' · ქუსლი {p["heelCm"]} სმ' if p.get('heelCm') is not None else ''
    sizes = f'<div class="meta">ზომები: {esc(p["sizes"])}</div>' if p.get('sizes') else ''
    old = f'<span class="old">{p["oldPriceEur"]} €</span>' if p.get('oldPriceEur') else ''
    disc = f'<span class="disc">-{p["discountPct"]}%</span>' if p.get('discountPct') else ''
    if p.get('totalScore') is not None:
        score = f'<span class="score">★ {p["totalScore"]}/100</span>'
    elif p.get('autoScore') is not None:
        score = f'<span class="score">★ {p["autoScore"]}/50</span>'
    else:
        score = ''
    geo = '<span class="geo">საქართველოშია</span>' if p.get('rarity') == 0 else ''
    star = f'<button class="star" data-no="{p["modelNo"]}" aria-label="მონიშვნა" title="მონიშვნა">☆</button>'
    return (f'<article class="card"><div class="ph"><span class="no">#{p["modelNo"]}</span>{disc}{score}{geo}{star}{img}</div>'
            f'<div class="pad"><div class="brand">{esc(p.get("brand"))}</div><div class="name">{esc(p.get("name"))}</div>'
            f'<div class="meta">{esc(cat)} · {esc(p.get("colorLabel") or p.get("color") or "")}{heel}</div>{sizes}'
            f'<div class="price">{p.get("priceEur","")} €{old}</div>'
            f'<a class="store" href="{esc(p.get("url"))}" target="_blank" rel="noopener">{esc(p.get("store"))} ↗</a></div></article>')

def main():
    by_url, by_no = load_old()
    products = {}
    for f in sorted(glob.glob(os.path.join(EXPORT,'chunk*.json'))):
        for p in json.load(open(f)):
            if p.get('modelNo') is not None and p.get('status','active') == 'active':
                products[p['modelNo']] = norm(p, by_url, by_no)
    rows = sorted(products.values(), key=lambda p: -p['modelNo'])
    if len(rows) < 1000: raise SystemExit(f'refusing: only {len(rows)} products exported')
    # Paris Style score (stage 1 auto 0-50 + manual overlay 0-50).
    # Overlay is read-only here: sync never writes shoes/manual-overlay.json.
    overlay = load_overlay(os.path.join(ROOT, 'shoes', 'manual-overlay.json'))
    for p in rows:
        for k in ('autoScore','totalScore','manualScore','rarity','marked','postedAt'):
            p.pop(k, None)
        apply_scores(p, overlay)
    scored = sum(1 for p in rows if p.get('autoScore') is not None)
    top = sum(1 for p in rows if (p.get('autoScore') or 0) >= 40)
    total = len(rows); max_no = max(p['modelNo'] for p in rows)
    with_img = sum(1 for p in rows if p.get('imageUrl') or p.get('imageBlob'))
    cat_c, col_c = Counter(p['category'] for p in rows), Counter(p['colorGroup'] for p in rows)
    brand_c = Counter(p.get('brand') for p in rows if p.get('brand'))
    gender_c = Counter(p.get('gender') or classify_gender(p) for p in rows)
    brands = [{'name':k,'count':v} for k,v in brand_c.most_common()]
    summary_in = {}
    sp = os.path.join(EXPORT,'summary.json')
    if os.path.exists(sp): summary_in = json.load(open(sp))
    parts = [rows[i:i+1000] for i in range(0, total, 1000)]
    changed = []
    for i, part in enumerate(parts, 1):
        write_if_changed(os.path.join(ROOT,'shoes',f'shoes-part{i}.json'),
                         json.dumps(part, ensure_ascii=False, separators=(',',':')), changed)
    summary = {'totalProducts': total, 'maxModelNo': max_no, 'totalStores': 149,
               'checkedStores': summary_in.get('checkedStores'), 'withImages': with_img,
               'imageless': total-with_img, 'scored': scored, 'topScored': top,
               'categoryCounts': dict(cat_c),
               'colorCounts': dict(col_c), 'genderCounts': dict(gender_c),
               'brands': brands,
               'parts': len(parts), 'note': 'Auto-synced from Muse shoe artifact every 30 min; only changed files are pushed.'}
    write_if_changed(os.path.join(ROOT,'shoes','catalog-summary.json'),
                     json.dumps(summary, ensure_ascii=False, indent=1), changed)
    # app.js: TOTAL / PARTS / cache version / part loading bounds
    app_path = os.path.join(ROOT,'app.js'); app = open(app_path).read()
    version = hashlib.sha256((json.dumps(rows, ensure_ascii=False, sort_keys=True)+app).encode()).hexdigest()[:8]
    app = re.sub(r"const PAGE=48,STEP=96,TOTAL=\d+(?:,PARTS=\d+)?,V='\?v=[^']*';",
                 f"const PAGE=48,STEP=96,TOTAL={total},PARTS={len(parts)},V='?v={version}';", app)
    app = app.replace('loadedParts<4','loadedParts<PARTS').replace('loadedParts+failedParts>=4','loadedParts+failedParts>=PARTS')
    app = re.sub(r"\[1,2,3,4\]\.map", "Array.from({length:PARTS},(_,i)=>i+1).map", app)
    app = app.replace("' · ნომრები #1–#'+TOTAL", "' · ნომრები #1–#'+Math.max(...all.map(p=>p.modelNo))")
    write_if_changed(app_path, app, changed)
    # index.html: stats, chips, first48 data+grid, counts, app version
    idx_path = os.path.join(ROOT,'index.html'); idx = open(idx_path).read()
    if 'window.__imgErr' not in idx.split('</head>')[0]:
        early = ("<script>window.__imgErr=function(img){var r=(img.dataset.srcs||'').split('\\n').filter(Boolean);"
                 "if(r.length){img.dataset.srcs=r.slice(1).join('\\n');img.src=r[0];}"
                 "else{var d=document.createElement('div');d.className='noimg';d.textContent='ფოტო არ არის';img.replaceWith(d);}};</script>")
        idx = idx.replace('</head>', early + '</head>', 1)
    idx = re.sub(r'<p id="stats" class="stats">[^<]*</p>',
                 f'<p id="stats" class="stats">{total} / {total} მოდელი · {with_img} ფოტოთი · ნომრები #1–#{max_no}</p>', idx)
    idx = re.sub(r'<p id="status">[^<]*</p>', f'<p id="status">{total} მოდელი</p>', idx)
    cats = ''.join(f'<button data-k="{k}" class="{"active" if k=="all" else ""}">{label} ({total if k=="all" else cat_c.get(k,0)})</button>' for k,label in CATS)
    idx = re.sub(r'<nav id="cats"[^>]*>.*?</nav>', f'<nav id="cats" class="chips" aria-label="კატეგორიები">{cats}</nav>', idx, flags=re.S)
    cols = ''.join(f'<button data-k="{k}" class="{"active" if k=="all" else ""}"><span class="dot" style="background:{d}"></span>{label} ({total if k=="all" else col_c.get(k,0)})</button>' for k,label,d in COLOURS)
    idx = re.sub(r'<nav id="colours"[^>]*>.*?</nav>', f'<nav id="colours" class="chips" aria-label="ფერები">{cols}</nav>', idx, flags=re.S)
    # gender chips (women/men/girl/boy) with counts; insert if missing
    gchips = ''.join(f'<button data-k="{k}" class="{"active" if k=="all" else ""}">{label} ({total if k=="all" else gender_c.get(k,0)})</button>' for k,label in GENDERS)
    gnav = f'<div class="brandlabel">სქესი</div><nav id="genders" class="chips" aria-label="სქესი">{gchips}</nav>\n'
    if 'id="genders"' in idx:
        idx = re.sub(r'<div class="brandlabel">სქესი</div><nav id="genders"[^>]*>.*?</nav>\n?', lambda m: gnav, idx, flags=re.S)
    else:
        idx = idx.replace('<div class="brandlabel">ბრენდი</div>', gnav + '<div class="brandlabel">ბრენდი</div>', 1)
    if 'value="gender"' not in idx:
        idx = idx.replace('<option value="discount">', '<option value="gender">სქესით: ქალი, კაცი, გოგო, ბიჭი</option><option value="discount">', 1)
    # brand dropdown (A-Z, with counts) + top-brand chips; insert if missing
    opts = f'<option value="all">ბრენდი: ყველა ({total})</option>' + ''.join(
        f'<option value="{esc(b["name"])}">{esc(b["name"])} ({b["count"]})</option>'
        for b in sorted(brands, key=lambda x: x['name'].lower()))
    if 'id="brand"' in idx:
        idx = re.sub(r'<select id="brand"[^>]*>.*?</select>', lambda m: f'<select id="brand" aria-label="ბრენდი">{opts}</select>', idx, flags=re.S)
    else:
        idx = idx.replace('<select id="sort"', f'<select id="brand" aria-label="ბრენდი">{opts}</select>\n<select id="sort"', 1)
    if 'value="brand"' not in idx:
        idx = idx.replace('<option value="discount">', '<option value="brand">ბრენდით: A–Z</option><option value="discount">', 1)
    bchips = f'<button data-k="all" class="active">ყველა ბრენდი ({total})</button>' + ''.join(
        f'<button data-k="{esc(b["name"])}">{esc(b["name"])} ({b["count"]})</button>' for b in brands[:14])
    bnav = f'<div class="brandlabel">ბრენდი</div><nav id="brands" class="chips" aria-label="ბრენდები">{bchips}</nav>\n'
    if 'id="brands"' in idx:
        idx = re.sub(r'<div class="brandlabel">ბრენდი</div><nav id="brands"[^>]*>.*?</nav>\n?', lambda m: bnav, idx, flags=re.S)
    else:
        idx = idx.replace('<nav id="cats"', bnav + '<nav id="cats"', 1)
    if '#brands{' not in idx:
        idx = idx.replace('.chips button.active{', '#brands{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}#brands button{flex:0 0 auto}.brandlabel{font-size:12px;font-weight:700;color:var(--dim);margin-top:10px}\n.chips button.active{', 1)
    # score sort option + marking filter chips + score/star styles
    if 'value="score"' not in idx:
        idx = idx.replace('<option value="discount">', '<option value="score">ქულით: საუკეთესო პირველი</option><option value="discount">', 1)
    mnav = (f'<div class="brandlabel">შერჩევა</div><nav id="marks" class="chips" aria-label="შერჩევა">'
            f'<button data-k="all" class="active">ყველა</button>'
            f'<button data-k="marked">★ მონიშნული</button>'
            f'<button data-k="top">ტოპი 40+ ({top})</button></nav>\n')
    if 'id="marks"' in idx:
        idx = re.sub(r'<div class="brandlabel">შერჩევა</div><nav id="marks"[^>]*>.*?</nav>\n?', lambda m: mnav, idx, flags=re.S)
    else:
        idx = idx.replace('<div class="brandlabel">სქესი</div>', mnav + '<div class="brandlabel">სქესი</div>', 1)
    if '.score{' not in idx:
        idx = idx.replace('.chips button.active{',
            '.score{position:absolute;left:4px;bottom:4px;z-index:2;border-radius:99px;background:#b8860bd9;color:#fff;padding:1px 7px;font-size:11px;font-weight:800}'
            '.geo{position:absolute;left:4px;bottom:26px;z-index:2;border-radius:99px;background:#c0392bd9;color:#fff;padding:1px 7px;font-size:11px;font-weight:800}'
            '.star{position:absolute;right:4px;bottom:4px;z-index:2;width:30px;height:30px;border:0;border-radius:99px;background:#00000080;color:#fff;font-size:17px;line-height:1;cursor:pointer}'
            '.star.on{background:#b8860b;color:#fff}\n.chips button.active{', 1)
    grid = ''.join(card(p,i) for i,p in enumerate(rows[:48]))
    idx = re.sub(r'(<section id="grid" class="grid">).*?(</section>)', lambda m: m.group(1)+grid+m.group(2), idx, flags=re.S)
    first = json.dumps(rows[:48], ensure_ascii=False, separators=(',',':'))
    counts = json.dumps({'cat':dict(cat_c),'col':dict(col_c),'brands':brands,'gender':dict(gender_c)}, ensure_ascii=False, separators=(',',':'))
    idx = re.sub(r'window\.__FIRST48=.*?;window\.__COUNTS=\{.*?\};',
                 lambda m: f'window.__FIRST48={first};window.__COUNTS={counts};', idx, flags=re.S)
    idx = re.sub(r'app\.js\?v=[^"]*', f'app.js?v={version}', idx)
    write_if_changed(idx_path, idx, changed)
    # Photos live in the repo (photos/<shard>/<modelNo>.svg) so Pages does
    # not depend on blob links. Every sync automatically downloads
    # missing photos (newest first, chunked so blocked hosts cannot
    # stall older models; known imageUrl first, then og:image scrape)
    # and the new files join `changed`, pushed via git deploy key
    # (no connector file/size cap, so up to 6000 new photos per sync).
    try:
        import subprocess
        out = subprocess.run([sys.executable, os.path.join(ROOT,'scripts','fetch_photos.py'),
                              '--scrape','1500','--known-limit','30000','--max-new','6000',
                              '--workers','48'], capture_output=True, text=True, timeout=1700)
        photos = json.loads(out.stdout.strip().splitlines()[-1])
        changed += [p for p in photos.get('new',[]) if p not in changed]
    except Exception as e:
        print(f'photo fetch skipped: {e}', file=sys.stderr)
    print(json.dumps({'total':total,'maxModelNo':max_no,'withImages':with_img,'parts':len(parts),
                      'version':version,'changed':changed}, ensure_ascii=False))

if __name__ == '__main__': main()
