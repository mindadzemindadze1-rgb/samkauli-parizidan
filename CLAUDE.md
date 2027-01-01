# Paris Style — handover for Claude

Owner: Natia Mindadze. Brand: **Paris Style**, slogan „ის, რასაც საქართველოში ვერ ნახავ“.
France → Georgia pre-order fashion (shoes, jewellery, bags, clothing). No stock before customer orders/pays.
Social: Facebook Page Paris Style (facebook.com/samkauliparizidan), Instagram @parisstyle.paris, TikTok @samkauli.parizida (rename to Paris Style due 2027-01-03).

## This repo
- `index.html` + `styles.css` + `app.js` — GitHub Pages homepage = **internal shoe catalog only** (not jewellery). Visual mirror of Muse internal site: cream/bordeaux/gold, compact cards, #modelNo, colour chips, heel/colour sorting, search by number.
- `shoes/shoes-part1-4.json` — 3,681 models, permanent `modelNo` #1–#3681, brand/store/EUR price/discount/sizes/heel/colour/store URL, `imageUrl` = store photo URL where fetched (1,208), `imageBlob` = Muse public-copy photo fallback.
- `shoes/catalog-summary.json`, `shoe-stores/` — 149 Paris shoe stores.
- `products.json` — 252 jewellery products (GEL prices), NOT on homepage.
- `code/` — full Muse Space source (client+server+drizzle) for: internal shoe site, customer shop, internal discounts, Paris Buyer, discount-sites. Excludes app.db, photo blobs, audits, build output, secrets.
- `shoe-collect-mcp/` — unified MCP: collection + photo + colour-from-photo (ignore white bg) + 2-day monitoring. Older `shoe-photo-mcp/`, `shoe-monitor-mcp/` kept as history.
- `skills/` — Instagram Paris Style, promo-video skill.
- `paris-style/customer-profile.md`

## Rules (Natia)
- Georgian replies, short. Never Russian.
- Show exact content before sending/posting anything; explicit consent before each promo video; new model photo per video; model never speaks (voiceover background); numbers as words in Georgian voiceover; end „მოგვწერეთ პირადში“.
- Jewellery pricing: store EUR +100% → GEL; expensive pieces: GEL + customs +30%. Fashion posters used +100% then +18% customs (confirm before reuse).
- Model numbers permanent, never reuse; new models auto-numbered.
- Monitoring every 2 days: price/discount/availability; blocked ≠ removed; no bypassing site blocks/CAPTCHA.
- Repo made temporarily public 2027-01-01 for GitHub Pages; ask Natia before keeping public.

## Known gaps
- Store photo URLs fetched for 1,208/3,681 (rest blocked/JS — use browser agent / shoe-collect MCP, do not invent).
- Colour-from-photo analysis not yet run on catalog (colorsChecked=0); store colour text may mix (red filter had black).
- Binary photos not in repo (snapshot push is UTF-8 only, 2,000 files/16 MiB).
- Internal collection: 54/149 stores checked at snapshot; automation every 4h in Muse Space.
