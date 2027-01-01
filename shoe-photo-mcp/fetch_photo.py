#!/usr/bin/env python3
"""Legitimate product-photo fetcher: og:image / twitter:image / JSON-LD / img srcset.
No login/paywall bypass, no CAPTCHA solving, 1 req/sec per host, honest UA."""
import json, re, sys, time, hashlib, os
from urllib.request import Request, urlopen
from urllib.parse import urljoin, urlparse
from html import unescape

UA="Mozilla/5.0 (compatible; SamkauliParizidanInternal/1.0; +internal catalog)"
_last={}
def fetch(url, timeout=20):
    host=urlparse(url).netloc
    wait=1.0-(time.time()-_last.get(host,0))
    if wait>0: time.sleep(wait)
    _last[host]=time.time()
    req=Request(url,headers={"User-Agent":UA,"Accept":"text/html,image/*,*/*;q=0.8","Accept-Language":"fr-FR,fr;q=0.9"})
    with urlopen(req,timeout=timeout) as r:
        return r.status, r.headers.get_content_type(), r.read(8_000_000), r.geturl()

def candidates(html, base):
    out=[]
    for pat in [r'<meta[^>]+property=["\']og:image(?::secure_url)?["\'][^>]+content=["\']([^"\']+)',
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image',
                r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\']+)',
                r'<link[^>]+rel=["\']image_src["\'][^>]+href=["\']([^"\']+)']:
        out += re.findall(pat, html, re.I)
    for m in re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html, re.S|re.I):
        try:
            def walk(x):
                if isinstance(x,dict):
                    for k,v in x.items():
                        if k=="image":
                            if isinstance(v,str): out.append(v)
                            elif isinstance(v,list): out += [i if isinstance(i,str) else i.get("url","") for i in v]
                            elif isinstance(v,dict): out.append(v.get("url",""))
                        else: walk(v)
                elif isinstance(x,list):
                    for i in x: walk(i)
            walk(json.loads(unescape(m.strip())))
        except Exception: pass
    # __NEXT_DATA__ / embedded JSON image urls
    out += re.findall(r'"(?:image|imageUrl|image_url|src)"\s*:\s*"(https?://[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"', html, re.I)
    for srcset in re.findall(r'<img[^>]+srcset=["\']([^"\']+)', html, re.I):
        parts=[p.strip().split()[0] for p in srcset.split(",") if p.strip()]
        if parts: out.append(parts[-1])
    out += re.findall(r'<img[^>]+(?:data-src|src)=["\']([^"\']+\.(?:jpg|jpeg|png|webp)[^"\']*)', html, re.I)
    seen=[]; 
    for u in out:
        u=urljoin(base, unescape(u).replace("\\/","/"))
        if u.startswith("http") and u not in seen and not any(s in u.lower() for s in ["logo","sprite","icon","placeholder","blank"]):
            seen.append(u)
    return seen

def adapter_candidates(product_url):
    """Site patterns verified from public product pages (browser fetch)."""
    m=re.search(r'chaussuresonline\.com/.*?/(\d+)\.awp', product_url)
    if m:
        ref=m.group(1)
        return [f"https://www.chaussuresonline.com/CHAUSSURESONLINE_WEB/photos/Web/{ref}_{i}.jpg" for i in (1,2,3)]
    return []

def get_photo(product_url, download_to=None):
    adapter=adapter_candidates(product_url)
    try:
        status,ctype,body,final=fetch(product_url)
    except Exception as e:
        # Server blocked (e.g. ChaussuresOnline drops datacenter IPs):
        # still return verified-pattern image URL for browser-agent download.
        return {"product_url":product_url,"final_url":product_url,"status":None,
                "candidates":adapter,"image_url":adapter[0] if adapter else None,
                "file":None,"blocked":True,"error":f"{type(e).__name__}: {e} — use browser agent to download image_url, then saveproductimage"}
    if ctype.startswith("image/"):
        cands=[final]
    else:
        cands=candidates(body.decode("utf-8","ignore"), final)
    result={"product_url":product_url,"final_url":final,"status":status,"candidates":cands[:10],"image_url":None,"file":None,"error":None}
    for u in cands[:6]:
        try:
            s,ct,data,fu=fetch(u)
            if ct.startswith("image/") and len(data)>3000:
                result["image_url"]=fu; result["bytes"]=len(data); result["content_type"]=ct
                if download_to:
                    os.makedirs(os.path.dirname(download_to) or ".",exist_ok=True)
                    open(download_to,"wb").write(data); result["file"]=download_to
                return result
        except Exception as e:
            result["error"]=f"{type(e).__name__}: {e}"
    if not cands: result["error"]="no image candidate in og/JSON-LD/img (site may need browser agent)"
    return result

if __name__=="__main__":
    url=sys.argv[1]; out=sys.argv[2] if len(sys.argv)>2 else None
    print(json.dumps(get_photo(url,out),ensure_ascii=False,indent=2))
