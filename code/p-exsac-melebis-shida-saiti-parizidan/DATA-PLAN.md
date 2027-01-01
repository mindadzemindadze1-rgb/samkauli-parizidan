# Data Plan

## Context provenance
- `ოღონდ გაითვალისწინე რომ ყველა ფეხსაცმელი რაც კი ამათ ყველა საიტზე უდევს ჩვენ შიდა საიტზეც უნდა იდოს.` (user follow-up; catalog must aim at full coverage of all 149 stores, with honest coverage progress shown)
- `Use the database at ~/workspace/shoe-stores-paris/shoe-stores-paris.md and .csv (149 Paris shoe stores/brands).` (parent handoff; store list source)
- `Aggregate as many real shoe models as possible from those sites, with photo, brand, store, EUR price, discount, link, sorted/filterable by category: მაღალქუსლიანი, ჩექმა, დაბალი ფეხსაცმელი, სპორტული, ღია ფეხსაცმელი etc. Internal site only, Georgian UI. Do not invent products/prices/images; only verified from source pages. Daily refresh.` (parent handoff)
- Parent conversation: `სულ 149 მაღაზია/ბრენდი პარიზში. ყველაზე მრავალფეროვანი: Galeries Lafayette, Samaritaine, Printemps, Bon Marché. აუთლეტი: La Vallée Village, One Nation.`

## Tested sources
### ~/workspace/shoe-stores-paris/shoe-stores-paris.csv
**Used by**: seedStores (embedded constant generated from CSV at build time), store directory UI, refresh rotation
**Test command**: `python3 csv read of shoe-stores-paris.csv`
**Sample output**: 149 rows; only 15 have website_url (Bobbies, Jonak, Printemps, Samaritaine, Bon Marché, Sarenza, Spartoo etc.); columns name,type,brands_carried,paris_address_area,website_url,sale_soldes_notes
**Processing**: embed all 149 as seed constant; insert once if stores table empty; website_url kept verbatim where present, otherwise agent finds official site during refresh and saves it back.

### Direct store-site fetch (probe)
**Used by**: rejected as primary channel; image bytes fetched in saveProducts from agent-supplied image URLs
**Test command**: `curl -sL -A Mozilla/5.0 https://www.jonak.fr / sarenza.com / printemps.com / bobbies.com`
**Sample output**: jonak.fr 200 (628KB, product links present); sarenza.com 403; printemps.com 403; bobbies.com connection fail
**Processing**: heterogeneous + bot-blocked sites make server-side scraping unreliable across 149 stores.

### ctx.tool.web_search (probe)
**Used by**: not primary; agent browsing instead
**Test command**: `bun probe-ctx.js` with web_search('chaussures femme escarpins soldes Paris Jonak Minelli prix euros')
**Sample output**: results with title/url/snippet containing model names and prices (e.g. Jonak Paris models on boozt.com), but snippets mix currencies/regions and lack reliable EUR price + image per model
**Processing**: insufficient alone for verified photo+EUR price+discount per model.

## Agent-task sources
### Store catalog collection (all 149 stores, rotating batches)
**Delivered by**: refreshCatalog -> ctx.agent.spawnTask(expectsAction: saveProducts) ; agent also calls markStoreChecked / removeProducts
**Checked with**: CSV store list above; agent browses each store's official site (finds official URL when CSV lacks one), opens women's shoe category/listing pages, and saves only models actually seen with name, brand, store, EUR price, old price/discount if shown, product URL, image URL, category mapped to: მაღალქუსლიანი / ჩექმა და ბოტილიონი / დაბალი ფეხსაცმელი / სპორტული და სნიკერი / ღია ფეხსაცმელი და სანდალი / ბალეტკა და მოკასინი / სხვა. No invented products, prices or images; imageless rows allowed only if photo truly unavailable, rendered cleanly. saveProducts downloads image bytes into ctx.blobs (owned copy) and upserts by product URL.
**Coverage honesty**: UI shows checked-stores progress (X/149) and total models; catalog grows each daily run until all stores covered, then re-checks oldest first, removing ended models only when agent verifies they are gone.

## Long-term data behavior
- **Refresh policy**: daily cron (refresh trigger: daily) calling refreshCatalog, which spawns agent for next batch of least-recently-checked stores; manual refresh button same path; post-submit initial populate.
- **Growth**: products upserted by URL, add-and-keep; removal only via verified-gone list from agent.
- **Ordering**: default newest-checked first; user sorts by price asc/desc, discount, name; filters category/brand/store/search/discount-only.
- **Time semantics**: checked_at instants rendered viewer-local (Europe/Paris user); prices EUR as shown on source.

## Rejected approaches
- **Tried**: direct fetch/scrape of store sites from server action
  **Why rejected**: 403s (Sarenza, Printemps), connection failures, 149 heterogeneous sites; agent browsing is the reliable channel.
- **Tried**: ctx.tool.web_search snippets as product source
  **Why rejected**: mixed currencies, no dependable per-model image/EUR price.
- **Tried**: claiming full catalog on day one
  **Why rejected**: impossible to verify every model on 149 sites in one pass; show real coverage progress instead.

## Photo download (2027-01-01 edit)
- User: `ფოტოები მინდა რომ გადმოყონდეს` / every card must show the real photo on the internal site, no click-through needed.
- Diagnosis: 32/35 models imageless. BazarChic photos downloaded fine; Printemps agent supplied no imageUrl; Citadium supplied imageUrl but its CDN (media-cdn.citadium.com) returns 403 to server/datacenter fetches (tested plain, Referer, full browser headers, weserv proxy — all blocked). Printemps pages also 403 server-side.
- Fix: saveProducts tries supplied imageUrl + up to 4 imageUrls variants + product-page og:image/JSON-LD, with Referer, storable-format Accept, byte-sniffing (JPG/PNG/WEBP/GIF), URL variants (no-query, format params, .avif swap); returns imagelessUrls. New saveProductImage stores a browser-downloaded photo file passed as {"$file": path}. New backfillImages retries server download for imageless models, then spawns agent to download remaining photos in the browser (or exact same model+colour from brand official site) and save via saveProductImage. Refresh prompt makes photo mandatory per model and includes the imageless backfill list. UI shows photo coverage X/Y and a "ფოტოების ჩამოტვირთვა" button.

## Photo automation, other methods (2027-01-01 edit)
- User: automation stays on; use other methods so photos are fetched too.
- Tested live from sandbox: image proxies images.weserv.nl, i0.wp.com (Photon), external-content.duckduckgo.com all returned the real JPEG for a test image; Google gadgets proxy 404 (excluded); r.jina.ai reader 401/403 (excluded).
- New automated chain in downloadProductImage/backfillImages: (1) direct URL variants, (2) same photo via weserv/DuckDuckGo/Photon proxies, (3) product-page og:image/JSON-LD/srcset/data-src (relative URLs resolved), (4) ctx.tool.web_search exact brand+model+colour -> matching page on another host (brand+distinctive-token guard) -> its main photo, (5) browser agent: direct download, proxy curl, same model+colour from brand/other store, screenshot crop as last resort, saved via saveProductImage.
- Schedule: backfillImages every 6h (limit 60, agentCooldownHours 20) in addition to daily refreshCatalog; UI shows last photo-automation run.

## Deep collection (2027-01-01 edit)
- User: `მეტი მოდელები არ დევს` — too few models; parent: paginate sale/shoe listings, collect as many real models as possible per store (not first ~15-30), photos, all 149 stores, keep automation, speed up batches, no invented products.
- Diagnosis: daily cron, batch 10 stores, one agent, prompt cap ~60/store and agents stopped at first listing page (~15/store avg: 370 models / 25 stores).
- Fix: refreshCatalog spawns parallel agents (3 stores each, default batch 12); prompt mandates full pagination of soldes + every category listing (page suivante / ?page= / voir plus / infinite scroll) until exhausted or collected ≈ listing total ("X articles"); floors: ≥100 models when listing has 100+, ≥300 for 300+ department/platform listings, all models for small brands; extract from listing cards (open product page only if price/photo missing); save incrementally every ~40. markStoreChecked records siteTotal (models on site) — UI shows collected vs site total per store; rotation re-queues biggest coverage gap first, then fewest collected. Stores claimed (claimed_at) for 6h so frequent runs don't double up. Schedule: refresh every 4h (was daily), photo backfill stays 6h with limit 60. Post-submit refreshCatalog kicks a deep batch immediately.

## Publish-block repair, heel-length sort, compact layout (2027-01-01 edit)
- User: `არაზიარებს რაღაცა პრობლემა აქ. გაასწორე.` / sync blocked: "The image content check did not pass." Then: sort by length (სიგრძეზე); layout too spread out, wants compact grid with models visible immediately.
- Diagnosis (read-only scan of blobs/objects + index): 3,529 blobs / 391 MB for 3,681 models. All decode; formats JPEG 1,706 / WebP 1,819 / PNG 4, content types match keys. Problems: 26 MP Shopify originals (4160x6240), 1.6 MB PNG screenshots, 138 tiny 64x64 Magento thumbnails (Eram/Bocage width=64), 1,354 WebPs with EXIF + 124 XMP, ~57 orphaned blobs (replaced/removed photos never deleted), a Rakuten banner and a Guess logo picked as product photos. Visual check of the 217 most anomalous images: all ordinary shoe commerce photos, nothing inappropriate.
- Fix: every stored photo is now a bounded normalized copy under products/n/ — weserv/Photon re-encode to ≤800px JPEG q80 (metadata stripped, thumbnail params stripped first so 64px thumbs become full-size), direct/DDG downloads accepted only ≤1600px side, ≤900 KB, ≥150px short side (dimension parser in actions.ts). saveProductImage enforces the same bounds with agent guidance. New repairImages action re-downloads all old-style photos normalized (resumable cursor, parallel, time-budgeted), clears oversized photos whose source is unreachable so backfill re-adds them bounded, deletes orphaned blobs older than 24h, fills heel height from names; post-submit run + hourly schedule + UI button until remaining=0. removeProducts now deletes the removed models' blobs.
- Heel length: products.heel_cm (migration 0004). Parsed from model names ("talon 6 cm") and agent-supplied heelHeightCm when the store states it; never guessed. Sort heelAsc/heelDesc ("ქუსლის სიგრძით: დაბლიდან მაღლა / მაღლიდან დაბლა"), unknown last, heel badge on cards, coverage count shown when sorting.
- Layout: compact header (one-line stats, thin progress, small buttons, explanation collapsed), small category chips, one compact filter row, 3-column phone grid (4 sm / 6 lg) with small cards — models visible on the first screen.

## Colour sort/filter (2027-01-01 edit)
- User: `სორტირებაში ფერებით ფეხსაცმლის ფერებით სორტირება გავაკეთოთ.`
- Colour groups derived at read time from the store-stated colour text (French/English free text, e.g. "Noir", "Beige doré", "Rouge bordeaux"), falling back to colour words in the model name only when the colour field is empty; never inferred from the photo. Groups in sort order: შავი, თეთრი, ბეჟი/ნიუდი, ყავისფერი, ნაცრისფერი, წითელი, ვარდისფერი, ნარინჯისფერი, ყვითელი, მწვანე, ლურჯი, იისფერი, მეტალიკი (doré/argent/gold; "beige doré" counts metallic), მრავალფერიანი (patterns or two stated colours), ფერი არ წერია (unknown, last).
- getCatalog gains `color` filter + `color` sort (same colours together, newest inside group) and a `colors` facet whose counts follow the other active filters. UI: swatch chips with counts under the category chips, "ფერით: მსგავსი ფერები ერთად" in the sort dropdown, colour dot + stated colour (or group label) on each card. Refresh prompt now makes recording the stated colour mandatory when shown anywhere on the card/name/colour picker.
