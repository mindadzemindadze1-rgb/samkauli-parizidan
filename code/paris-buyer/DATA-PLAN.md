# Data Plan

## Context provenance
- `ბიზნესის დაწყება მინდა და დამეხმარე საფრანგეთიდან მინდა გავყიდო საქართველოსი . დამიწერე კონცეფცია და გამაკეთებინე საიტი  არ მინდა წინასწარ ვიყიდო სანამ არ შეუკვეთავენ და არ ჩარიცხავენ ფულს . ამიტომ ბიზნეს მოდელი შემირჩიე სწორი` (verbatim user request; defines the model: pre-order personal shopper / buyer service — customer orders and prepays first, owner buys in Paris only after payment, ships to Georgia. No stock inventory, no invented product catalog or prices.)
- Space description handed off: Georgian-language shop where customers browse categories and brands, see how ordering/delivery to Georgia works, submit an order request the owner can view and manage. Business name, commission %, contact channels and delivery terms are NOT confirmed by the user, so they ship as owner-editable settings with clearly editable defaults, never as fixed claims.
- No other external data: orders and settings are user-entered rows in the artifact DB. Category/brand lists are generic sourcing categories (bags, shoes, clothing, cosmetics/perfume, accessories) presented as "what you can order", not as stock or priced products.

## Tested sources
### Image search (build-time photos, copied into client/src/assets/)
**Used by**: client hero + category cards (static imports; runtime reads no external host)
**Test command**: `/opt/hatch/bin/image-search "Paris shopping street woman bags boutiques" --max-results 5` (plus handbag / shoes / perfume / clothing queries), then per-candidate preflight `curl -fsSLI -A 'Mozilla/5.0' -H 'Accept: image/png,image/jpeg,image/gif,image/webp,image/*;q=0.5' -H 'Referer: https://example.com/' '<url>'`
**Sample output / accepted candidates** (all preflight 200 with image content-type):
- Hero — Paris shopping street, woman with bags: https://to-do-in-paris.com/wp-content/uploads/2026/11/where-to-shop-in-paris-like-a-local-boutiques-concept-stores-and-charming-streets-20261104-122918.webp (200, image/webp, 183210 bytes; source page https://to-do-in-paris.com/shopping/where-to-shop-in-paris-like-a-local-boutiques-concept-stores-and-charming-streets/)
- Bags — handbag boutique shelves: https://www.sunzendisplay.com/wp-content/uploads/2026/products/handbag-display-shelf-retail-store.jpg (200, image/jpeg, 229232 bytes)
- Shoes — Galeries Lafayette shoe department: https://haussmann.galerieslafayette.com/wp-content/uploads/1970/01/espace-shoes-2.jpg (200, image/jpeg, 303924 bytes)
- Cosmetics/perfume — perfume boutique: https://i.pinimg.com/originals/04/84/d7/0484d7d1bbe5744eb13fd399b8b3f604.jpg (200, image/jpeg, 221823 bytes)
- Clothing — Paris boutique rack: https://lavieongrand.com/wp-content/uploads/2026/03/atelier-camille-shopping-saint-germain-scaled.jpg (200, image/jpeg, 525088 bytes)
**Rejected**: query-string/next-image URLs and shutterstock watermarked result (https://www.shutterstock.com/image-photo/274083158 — not a direct image file, watermark risk); a handbag result whose description noted gibberish placeholder text in-frame.
**Processing**: download accepted bytes at build time into `client/src/assets/`, verify pixel size with `gm identify` and visually with muse.read, convert if needed to jpg/webp, import in client. No remote image URLs at runtime.

## Long-term data behavior
- **Refresh policy**: none — no external feeds; orders/settings change only through the UI actions.
- **Growth**: one row per submitted order request; owner updates status (new → quoted → paid → purchased → shipped → delivered / cancelled) and quoted price/notes.
- **Ordering**: owner order list newest first, filterable by status.
- **Time semantics**: order created_at is an instant rendered viewer-local; no event-time fields.
- **Access**: submitting an order and reading public settings are open to anyone with the link (customers); listing/managing orders and editing settings are owner-only, enforced server-side via ctx.viewer.isOwner.

## Rejected approaches
- **Tried**: classic e-commerce catalog with products and prices.
  **Why rejected**: user explicitly does not want to buy stock in advance; invented products/prices would be fake inventory. Pre-order request model with a price-quote step instead.
- **Tried**: fixed commission/delivery promises in copy.
  **Why rejected**: not confirmed by user; ship as owner-editable settings and qualitative wording (exact quote and timeline confirmed per order).
