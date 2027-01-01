import {
  defineAction,
  finishBackgroundRefresh,
  refreshStatus,
  refreshStatusSchema,
  startBackgroundRefresh,
  z,
  type ActionsModule,
  type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const AGENT_KEY = "agent-products";
// Refresh is additive (owner's rule): new on-sale pieces are added and a
// stored piece stays on the shop as long as it is still on sale. A stored
// piece is removed only when a re-check finds it outdated — sale ended,
// price back at/above 50 EUR, sold out, or page gone.
const MAX_NEW_PER_STORE = 12;
// Safety ceiling per store: at the ceiling, refresh stops adding new
// pieces rather than evicting ones still on sale.
const MAX_STORED_PER_STORE = 80;
// Stored pieces re-checked per store on each refresh, oldest confirmation
// first, so every piece is verified again within a few refreshes.
const SALE_CHECK_PER_STORE = 15;
// Backstop: a piece that has not been confirmed on sale for this long,
// despite daily re-checks, counts as outdated and is removed.
const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

interface StoreDef {
  key: string;
  name: string;
  hosts: string[];
  // For brands collected through a shared retailer (Zalando France):
  // the piece's title must name this brand, so another brand sold on
  // the same host can never be saved under this storeKey.
  brand?: string;
}

const STORES: StoreDef[] = [
  { key: "agatha", name: "Agatha Paris", hosts: ["agatha.fr", "agathaparis.com"] },
  { key: "swarovski", name: "Swarovski", hosts: ["swarovski.com"] },
  { key: "thomas-sabo", name: "Thomas Sabo", hosts: ["thomassabo.com"] },
  { key: "zag", name: "Zag Bijoux", hosts: ["zagbijoux.fr"] },
  { key: "pandora", name: "Pandora", hosts: ["pandora.net"] },
  { key: "satellite", name: "Satellite Paris", hosts: ["satelliteparis-boutique.com"] },
  { key: "nilai", name: "Nilaï Paris", hosts: ["nilai.fr"] },
  { key: "balabooste", name: "Balaboosté Paris", hosts: ["balabooste.com"] },
  // Added by the owner 2026-12-27: COACH, DKNY and Kate Spade, collected
  // from their discounted women's jewellery on Zalando France (their own
  // French sites rarely discount jewellery under 50 EUR).
  { key: "coach", name: "COACH", hosts: ["zalando.fr"], brand: "coach" },
  { key: "dkny", name: "DKNY", hosts: ["zalando.fr"], brand: "dkny" },
  { key: "kate-spade", name: "Kate Spade", hosts: ["zalando.fr"], brand: "kate spade" },
];

// Refresh collects the stores in parallel groups; each group is one
// browsing-agent task that saves through saveAgentProducts.
const STORE_GROUPS: string[][] = [
  ["agatha", "swarovski", "thomas-sabo", "zag"],
  ["pandora", "satellite", "nilai", "balabooste"],
  ["coach", "dkny", "kate-spade"],
];

interface ProductInput {
  storeKey: string;
  storeName: string;
  title: string;
  titleKa: string | null;
  category: string;
  priceCents: number;
  oldPriceCents: number | null;
  discountPct: number | null;
  url: string;
  imageUrl: string | null;
  imageBlobKey: string | null;
  descriptionKa: string | null;
  weight: string | null;
  dimensionsCm: string | null;
  size: string | null;
  specsCheckedAt: Date | null;
  detailsKa: string | null;
  priceGelOverride: number | null;
  aiAnalysisKa: string | null;
  aiAnalyzedAt: Date | null;
  videoAdKa: string | null;
}

function categoryOf(text: string): string {
  const t = text.toLowerCase();
  if (/oreille|boucle|créole|creole|dormeuse|earring|earcuff|piercing|puce|clou|huggie/.test(t)) return "საყურე";
  if (/bague|ring/.test(t)) return "ბეჭედი";
  if (/bracelet|jonc|manchette|bangle/.test(t)) return "სამაჯური";
  if (/collier|sautoir|pendentif|chaîne|chaine|necklace|pendant/.test(t)) return "ყელსაბამი";
  if (/charm/.test(t)) return "ჩარმი";
  return "სხვა";
}

function isJewellery(text: string): boolean {
  const t = text.toLowerCase();
  // Belts and bag charms are accessories, not jewellery — Zalando even
  // files a Kate Spade chain belt under "Collier", so reject outright.
  if (/ceinture|\bbelt\b|bag charm|breloque.*sac|pendentif de sac|keychain/.test(t)) return false;
  if (/montre|watch|stylo|pen\b|sac\b|bag\b|lunettes|sunglasses|foulard|chapeau|décoration|decoration|figurine|parfum|porte-cl|trousse|pochette|bonnet|gants/.test(t)) {
    return /bague|boucle|collier|bracelet|créole|creole|pendentif|sautoir|jonc/.test(t);
  }
  return true;
}

function hashOf(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Product identity across refreshes: the same piece may come back with
// tracking parameters or a trailing slash, so identity is origin + path
// (+ Shopify variant, which distinguishes sizes/colours). The stored URL
// itself never changes on update, keeping product-page slugs stable.
function productIdentity(url: string): string {
  try {
    const u = new URL(url);
    const variant = u.searchParams.get("variant");
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}${variant ? `?variant=${variant}` : ""}`;
  } catch {
    return url;
  }
}

const IMAGE_HOSTS = [
  "shopify.com",
  "demandware.net",
  "scene7.com",
  "akamaized.net",
  "cloudinary.com",
  "cloudfront.net",
  "fastly.net",
  "imgix.net",
  // Zalando product photos (COACH / DKNY / Kate Spade).
  "ztat.net",
];

function imageHostAllowed(store: StoreDef, imageUrl: string): boolean {
  try {
    const url = new URL(imageUrl);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return [...store.hosts, ...IMAGE_HOSTS].some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function assertCanRefresh(ctx: Ctx): void {
  const viewer = ctx.viewer;
  if (!viewer) return; // background-task callback
  if (viewer.isOwner) return;
  if ("delegate" in viewer && viewer.delegate) return;
  throw new Error("განახლება მხოლოდ მფლობელს შეუძლია");
}

// Admin data (orders, markup, rate, per-store counts) is owner-only.
// Unlike refresh callbacks, no delegate or guest ever passes this.
function isOwner(ctx: Ctx): boolean {
  return ctx.viewer?.isOwner === true;
}

function assertOwner(ctx: Ctx): void {
  if (!isOwner(ctx)) throw new Error("ეს განყოფილება მხოლოდ მფლობელისთვისაა");
}

interface ShopSettings {
  markupPct: number;
  eurGelRate: number | null;
  rateDate: string | null;
  rateFetchedAt: Date | null;
  avatar1Name: string;
  avatar1Role: string;
  avatar2Name: string;
  avatar2Role: string;
  internalSiteUrl: string | null;
}

const AVATAR_DEFAULTS = {
  avatar1Name: "ელენე",
  avatar1Role: "ბრენდის სახე",
  avatar2Name: "სოფია",
  avatar2Role: "ბრენდის სახე",
};

async function loadSettings(ctx: Ctx): Promise<ShopSettings> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const row = rows[0];
  if (!row) {
    return { markupPct: 100, eurGelRate: null, rateDate: null, rateFetchedAt: null, ...AVATAR_DEFAULTS, internalSiteUrl: null };
  }
  return {
    markupPct: row.markupPct,
    eurGelRate: row.eurGelRate,
    rateDate: row.rateDate,
    rateFetchedAt: row.rateFetchedAt,
    avatar1Name: row.avatar1Name?.trim() ? row.avatar1Name : AVATAR_DEFAULTS.avatar1Name,
    avatar1Role: row.avatar1Role?.trim() ? row.avatar1Role : AVATAR_DEFAULTS.avatar1Role,
    avatar2Name: row.avatar2Name?.trim() ? row.avatar2Name : AVATAR_DEFAULTS.avatar2Name,
    avatar2Role: row.avatar2Role?.trim() ? row.avatar2Role : AVATAR_DEFAULTS.avatar2Role,
    internalSiteUrl: row.internalSiteUrl?.trim() ? row.internalSiteUrl : null,
  };
}

// Customer price: store EUR price + markup %, converted at the stored
// EUR/GEL rate, rounded to whole lari. Null until a rate is known —
// the shop never shows a price computed from an invented rate.
function priceGel(priceCents: number, s: ShopSettings): number | null {
  if (!s.eurGelRate || s.eurGelRate <= 0) return null;
  return Math.round((priceCents / 100) * (1 + s.markupPct / 100) * s.eurGelRate);
}

// The price customers see: the owner's per-product override when she has
// accepted one, otherwise the default markup calculation.
function customerPriceGel(
  row: { priceCents: number; priceGelOverride: number | null },
  s: ShopSettings,
): number | null {
  return row.priceGelOverride ?? priceGel(row.priceCents, s);
}

// Current EUR/GEL official rate from the National Bank of Georgia.
// On any failure the last stored rate stays in place.
async function fetchAndStoreRate(ctx: Ctx): Promise<boolean> {
  try {
    const res = await fetch(
      "https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?currencies=EUR",
      { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) },
    );
    if (!res.ok) return false;
    const data: unknown = await res.json().catch(() => null);
    if (!Array.isArray(data)) return false;
    const first = data[0] as { currencies?: unknown } | undefined;
    const currencies = Array.isArray(first?.currencies) ? first.currencies : [];
    const eur = currencies.find(
      (c): c is { code: string; rate: number; validFromDate?: string } =>
        !!c && typeof c === "object" && (c as { code?: unknown }).code === "EUR" &&
        typeof (c as { rate?: unknown }).rate === "number",
    );
    if (!eur || eur.rate <= 0) return false;
    const db = ctx.db<typeof schema>();
    const values = {
      id: 1,
      eurGelRate: eur.rate,
      rateDate: typeof eur.validFromDate === "string" ? eur.validFromDate.slice(0, 10) : null,
      rateFetchedAt: new Date(),
    };
    const existing = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
    if (existing[0]) {
      await db.update(schema.settings).set(values).where(eq(schema.settings.id, 1));
    } else {
      await db.insert(schema.settings).values({ ...values, markupPct: 100 });
    }
    return true;
  } catch {
    return false;
  }
}

async function tryDownloadImage(ctx: Ctx, store: StoreDef, imageUrl: string): Promise<string | null> {
  if (!imageHostAllowed(store, imageUrl)) return null;
  try {
    const res = await fetch(imageUrl, {
      headers: { "User-Agent": UA, Accept: "image/webp,image/png,image/jpeg,image/gif" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    const ext = type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/gif" ? "gif" : null;
    if (!ext) return null;
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > 8_000_000) return null;
    const key = `products/${store.key}-${hashOf(imageUrl)}.${ext}`;
    await ctx.blobs.put(key, bytes, { contentType: type });
    return key;
  } catch {
    return null;
  }
}

// A photo must come over on every refresh. The agent sometimes hands back a
// slightly altered image URL (changed extension, CDN realm or parameters)
// that 404s, so try sane variants first, then recover the real photo from
// the product page itself (og:image / twitter:image / JSON-LD).
async function downloadImage(ctx: Ctx, store: StoreDef, imageUrl: string | null): Promise<string | null> {
  if (!imageUrl) return null;
  const candidates: string[] = [];
  try {
    const url = new URL(imageUrl);
    if (url.searchParams.has("width")) {
      const smaller = new URL(imageUrl);
      smaller.searchParams.set("width", "1000");
      candidates.push(smaller.toString());
    }
    candidates.push(imageUrl);
    if (url.search) {
      const bare = new URL(imageUrl);
      bare.search = "";
      candidates.push(bare.toString());
    }
  } catch {
    return null;
  }
  for (const candidate of [...new Set(candidates)]) {
    const key = await tryDownloadImage(ctx, store, candidate);
    if (key) return key;
  }
  return null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function fetchPageImageUrls(store: StoreDef, productUrl: string): Promise<string[]> {
  const found: string[] = [];
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    try {
      const resolved = new URL(
        raw.startsWith("//") ? `https:${raw}` : decodeHtmlEntities(raw),
        productUrl,
      );
      if (resolved.protocol === "http:") resolved.protocol = "https:";
      const candidate = resolved.toString();
      if (imageHostAllowed(store, candidate) && !found.includes(candidate)) found.push(candidate);
    } catch {
      // Ignore unparseable candidates.
    }
  };

  // Shopify stores expose the product (with its real photo URLs) as JSON at
  // /products/<handle>.js and .json — more reliable than scraping the page.
  try {
    const url = new URL(productUrl);
    if (/\/products\/[^/]+\/?$/.test(url.pathname)) {
      const base = `${url.origin}${url.pathname.replace(/\/$/, "")}`;
      for (const jsonUrl of [`${base}.js`, `${base}.json`]) {
        try {
          const res = await fetch(jsonUrl, {
            headers: { "User-Agent": UA, Accept: "application/json", "Accept-Language": "fr-FR,fr;q=0.9" },
            signal: AbortSignal.timeout(20000),
          });
          if (!res.ok) continue;
          const data: unknown = await res.json().catch(() => null);
          if (!data || typeof data !== "object") continue;
          const root = data as Record<string, unknown>;
          const product =
            root.product && typeof root.product === "object"
              ? (root.product as Record<string, unknown>)
              : root;
          const images = product.images;
          if (Array.isArray(images)) {
            for (const img of images.slice(0, 3)) {
              if (typeof img === "string") add(img);
              else if (img && typeof img === "object" && "src" in img) {
                const src = (img as { src?: unknown }).src;
                if (typeof src === "string") add(src);
              }
            }
          }
          const image = product.image;
          if (typeof image === "string") add(image);
          else if (image && typeof image === "object" && "src" in image) {
            const src = (image as { src?: unknown }).src;
            if (typeof src === "string") add(src);
          }
          if (found.length > 0) return found;
        } catch {
          continue;
        }
      }
    }
  } catch {
    // Fall through to the product page itself.
  }

  try {
    const res = await fetch(productUrl, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "fr-FR,fr;q=0.9",
      },
      signal: AbortSignal.timeout(25000),
      redirect: "follow",
    });
    if (!res.ok) return found;
    const html = (await res.text()).slice(0, 2_000_000);
    const patterns = [
      /<meta[^>]+property=["']og:image:secure_url["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image:secure_url["']/i,
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
      /"image"\s*:\s*\[\s*"(https?:[^"]+)"/i,
      /"image"\s*:\s*"(https?:[^"]+)"/i,
    ];
    for (const pattern of patterns) add(html.match(pattern)?.[1]);
    return found;
  } catch {
    return found;
  }
}

interface PhotoHolder {
  url: string;
  imageUrl: string | null;
  imageBlobKey: string | null;
}

// Ensures the piece has its current store photo stored as an owned blob,
// recovering it from the product page when the supplied image URL fails.
async function ensurePhoto(ctx: Ctx, store: StoreDef, holder: PhotoHolder): Promise<boolean> {
  if (holder.imageBlobKey) return true;
  holder.imageBlobKey = await downloadImage(ctx, store, holder.imageUrl);
  if (holder.imageBlobKey) return true;
  for (const pageImage of await fetchPageImageUrls(store, holder.url)) {
    holder.imageBlobKey = await downloadImage(ctx, store, pageImage);
    if (holder.imageBlobKey) {
      holder.imageUrl = pageImage;
      return true;
    }
  }
  return false;
}

// Removes one stored piece and its photo (unless another piece shares
// the same photo blob). Only ever called for a piece a re-check found
// outdated, or one unconfirmed on sale past the stale backstop.
async function deleteProductRow(ctx: Ctx, row: ProductRow): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db.delete(schema.products).where(eq(schema.products.id, row.id));
  if (row.imageBlobKey) {
    const others = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.imageBlobKey, row.imageBlobKey));
    if (others.length === 0) {
      await ctx.blobs.delete(row.imageBlobKey).catch(() => undefined);
    }
  }
}

// Backstop: pieces not confirmed on sale for STALE_AFTER_MS despite the
// daily re-checks count as outdated. Runs only for stores a refresh
// actually reported on, so a broken refresh never empties the shop.
async function purgeStaleProducts(ctx: Ctx, storeKey: string): Promise<number> {
  const db = ctx.db<typeof schema>();
  const cutoff = Date.now() - STALE_AFTER_MS;
  const rows = await db
    .select()
    .from(schema.products)
    .where(eq(schema.products.storeKey, storeKey));
  let removed = 0;
  for (const row of rows) {
    const confirmedAt = (row.lastSeenOnSaleAt ?? row.fetchedAt).getTime();
    if (confirmedAt < cutoff) {
      await deleteProductRow(ctx, row);
      removed += 1;
    }
  }
  return removed;
}

// Additive save for one store (owner's rule): a piece already stored is
// updated in place — fresh EUR price and confirmation time, while the
// owner's accepted price, AI analysis, video package and previously
// collected Georgian texts/specs survive; a genuinely new piece is
// inserted; a stored piece the agent did not report is left untouched
// and stays on the shop until a re-check finds it outdated.
async function mergeStoreProducts(
  ctx: Ctx,
  store: StoreDef,
  deals: ProductInput[],
): Promise<{ added: number; updated: number }> {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.products)
    .where(eq(schema.products.storeKey, store.key));
  const byIdentity = new Map(existing.map((r) => [productIdentity(r.url), r]));
  const now = new Date();
  let added = 0;
  let updated = 0;
  let storedCount = existing.length;
  for (const deal of deals) {
    const prev = byIdentity.get(productIdentity(deal.url));
    if (prev) {
      await db
        .update(schema.products)
        .set({
          title: deal.title,
          titleKa: deal.titleKa ?? prev.titleKa,
          category: deal.category,
          priceCents: deal.priceCents,
          oldPriceCents: deal.oldPriceCents,
          discountPct: deal.discountPct,
          // Stored URL and photo stay (stable product-page slug); the
          // photo is only filled in when the stored piece has none.
          imageUrl: prev.imageBlobKey ? prev.imageUrl : (deal.imageUrl ?? prev.imageUrl),
          imageBlobKey: prev.imageBlobKey ?? deal.imageBlobKey,
          descriptionKa: deal.descriptionKa ?? prev.descriptionKa,
          weight: deal.weight ?? prev.weight,
          dimensionsCm: deal.dimensionsCm ?? prev.dimensionsCm,
          size: deal.size ?? prev.size,
          specsCheckedAt: deal.specsCheckedAt ?? prev.specsCheckedAt,
          detailsKa: deal.detailsKa ?? prev.detailsKa,
          lastSeenOnSaleAt: now,
        })
        .where(eq(schema.products.id, prev.id));
      updated += 1;
    } else if (storedCount < MAX_STORED_PER_STORE) {
      await db
        .insert(schema.products)
        .values({ ...deal, fetchedAt: now, lastSeenOnSaleAt: now });
      storedCount += 1;
      added += 1;
    }
    // At the per-store ceiling a new piece is skipped rather than
    // evicting a stored piece that is still on sale.
  }
  return { added, updated };
}

const STORE_LINES: Record<string, string> = {
  agatha: 'storeKey "agatha" — Agatha Paris, start at https://www.agatha.fr and find its outlet/soldes section.',
  swarovski:
    'storeKey "swarovski" — Swarovski France outlet: https://www.swarovski.com/fr-FR/c-swa-root/Categories/f/fg-shopby/fl-outlet/fg-shopby/fl-sale?loadMore=true&page=1&show=All&sort=relevance',
  "thomas-sabo":
    'storeKey "thomas-sabo" — Thomas Sabo France outlet: https://www.thomassabo.com/EU/fr_FR/outlet?start=0&sz=48',
  zag: 'storeKey "zag" — Zag Bijoux, start at https://zagbijoux.fr and find its archives/outlet/soldes section.',
  pandora:
    'storeKey "pandora" — Pandora France (fr.pandora.net) archives/soldes. If it requires sign-in to see prices, omit this store entirely.',
  satellite:
    'storeKey "satellite" — Satellite Paris, start at https://www.satelliteparis-boutique.com and find its outlet section (old collections at -50%).',
  nilai: 'storeKey "nilai" — Nilaï Paris promotions/archives: https://www.nilai.fr/collections/promotion',
  balabooste:
    'storeKey "balabooste" — Balaboosté Paris, start at https://www.balabooste.com and find its soldes/outlet selection.',
  coach:
    'storeKey "coach" — COACH women\'s jewellery on promo at Zalando France: https://www.zalando.fr/promo-montres-bijoux-femme/coach__taille-Taille---Unique/ (if the size filter hides rings, clear the size filter but keep the COACH brand and Promo filters). Only COACH pieces — no other brand from Zalando, and no watches, bags, belts or bag charms.',
  dkny:
    'storeKey "dkny" — DKNY women\'s jewellery on promo at Zalando France: https://www.zalando.fr/promo-montres-bijoux-femme/dkny/ Only DKNY pieces — no other brand from Zalando, and no watches.',
  "kate-spade":
    'storeKey "kate-spade" — kate spade new york women\'s jewellery at Zalando France: https://www.zalando.fr/montres-bijoux-femme/kate-spade/ and apply the Promo filter (discounted pieces only). Only kate spade new york pieces — no other brand from Zalando, and no watches, bags or belts.',
};

// Shared by the refresh agent and the backfill agent: bring over ALL data
// the store product page publishes, in Georgian, marking unpublished
// standard fields null instead of inventing values.
const DETAILS_RULES = `- detailsKa: a list of {label, value} entries in Georgian with ALL other data the product page publishes (do not repeat weight, dimensionsCm or size here — those are separate fields). Always include these standard fields, with value null when the page does not state them: "მასალა / მეტალი და მოოქროვება" (material/metal and plating, e.g. gold-plated brass, 925 silver, stainless steel), "ქვები / კრისტალები" (stones/crystals), "ფერი" (colour), "კოლექცია" (collection), "რეფერენსი (SKU)" (reference/SKU exactly as printed), "საკეტი / დამაგრება" (clasp/closure type), "წყალგამძლეობა" (water resistance), "გარანტია" (warranty), "მიწოდება საფრანგეთში" (delivery time and cost in France as stated on the page), "დაბრუნების პირობები" (returns terms as stated), "მოვლის ინსტრუქცია" (care instructions). Then add an entry for anything else the page states about the piece or the purchase (packaging, country of origin, certificates, adjustable/extension chain, hypoallergenic/nickel-free claims, engraving, gift options, payment in instalments, etc.) with a short Georgian label. Translate values into Georgian, keeping numbers, prices and references exact. Only state what the page actually says — never invent a material, stone, warranty, delivery term or any other value; a field the page does not publish stays null.`;

function agentMessage(storeKeys: string[], existingByStore: Map<string, ProductRow[]>): string {
  const lines = storeKeys.map((k, i) => `${i + 1}. ${STORE_LINES[k] ?? k}`).join("\n");
  // Refresh only ADDS: pieces already on the shop stay there as long as
  // they are on sale (a separate re-check removes outdated ones), so the
  // agent is told what is already stored and brings only new pieces.
  const existingSections = storeKeys
    .map((k) => {
      const rows = (existingByStore.get(k) ?? []).slice(0, 60);
      if (rows.length === 0) return "";
      const store = STORES.find((s) => s.key === k);
      const items = rows.map((r) => `- ${r.title} — ${r.url}`).join("\n");
      return `\nAlready on the shop from ${store?.name ?? k} (storeKey "${k}") — do NOT bring these again, they stay on the shop while on sale:\n${items}\n`;
    })
    .join("");
  return `Collect NEW discounted jewellery deals under 50 EUR from these French online stores and save them by calling the saveAgentProducts action of this Space. This shop's refresh only adds: pieces already on the shop (listed below per store) stay there as long as they are on sale, so bring only pieces that are NOT already listed. Work efficiently: outlet/soldes listing pages usually show title, prices, product links and photos, but open each chosen piece's product page — its Georgian description and its weight, dimensions and size come from there.

Stores to check:
${lines}
${existingSections}
Rules:
- Jewellery only: rings, earrings, necklaces, bracelets, charms, pendants. No watches, pens, decorations, bags or clothing.
- Only pieces currently discounted (a crossed-out old price, or clearly marked outlet/soldes price) AND priced under 50 EUR. On Zalando the discount is shown as "Prix médian / Prix habituel / Prix de référence : X € -Y%" next to the current price — that X is the old price (oldPriceEur); a piece with no such line is not discounted, skip it.
- Up to 8 NEW pieces per store (not in the already-on-the-shop lists above), preferring the biggest discounts.
- For each piece give: title exactly as on the site, titleKa (the product name in Georgian for customers — translate what the piece is, its colour/material/motif as the title states; NEVER include the brand or store name in titleKa), priceEur (current price, number), oldPriceEur (crossed-out price, number, or null if the site shows none), url (the exact product page URL copied from the site), imageUrl (the direct product photo URL from the site — required: if the listing does not expose it, open the product page to get the photo; skip a piece rather than saving it without a photo; copy imageUrl byte-for-byte from the site — never change its host, path, file extension or query parameters, and never construct one from the product name), descriptionKa (a product description in Georgian, 2-4 sentences, for the piece's own page on this Space), and weight, dimensionsCm, size and detailsKa (see below — always include all of them, null when the store does not publish the value).
- This Space is a customer-facing shop: customers must never learn where a piece is bought. In titleKa and descriptionKa never mention the store, the brand, the EUR price, the old price or the discount. For descriptionKa, write in Georgian only facts the site states: what the piece is, material/finish (e.g. gold-plated, silver, stainless steel), colour, stones or motifs, size/length/diameter, clasp or closure. Translate the site's own description; never invent a material, stone, size or property the site does not state. If the page gives almost nothing, describe only what the title itself says.
- weight: the piece's weight exactly as the product page states it (poids), formatted in Georgian, e.g. "12 გ" (convert kg to grams). Many stores do not publish weight — then null. Never estimate weight from the photo, material or size.
- dimensionsCm: the piece's dimensions in centimetres as the product page states them, with Georgian labels, e.g. "სიგრძე 42 სმ", "დიამეტრი 1.2 სმ", "კულონი 2 × 1.5 სმ", "სამაჯური 17 სმ". Convert millimetres to centimetres (15 mm = 1.5 სმ). Include every dimension the page gives (length, width, height, diameter, pendant size, chain length). Null if the page gives no dimensions — never estimate from the photo.
- size: the size as the store labels it (taille), e.g. ring size "54", "M", or a wrist size the page calls a size. A plain length in cm belongs in dimensionsCm, not here. Null if the store gives no labelled size.
${DETAILS_RULES}
- Never invent a price, discount, URL or image. If a store has no new qualifying pieces after checking, include it with an empty deals list — that removes nothing from the shop. If you could not check a store at all, omit it.
- Call saveAgentProducts once with all stores you checked.`;
}

// Re-check assignment: stored pieces stay on the shop as long as they are
// still on sale, so each refresh verifies the longest-unconfirmed ones
// and only a piece found outdated here is removed.
function saleCheckMessage(storeKeys: string[], rowsByStore: Map<string, ProductRow[]>): string {
  const sections = storeKeys
    .map((k) => {
      const rows = rowsByStore.get(k) ?? [];
      if (rows.length === 0) return "";
      const store = STORES.find((s) => s.key === k);
      const items = rows
        .map(
          (r, i) =>
            `${i + 1}. ${r.title} — last known price ${(r.priceCents / 100).toFixed(2)} EUR${r.oldPriceCents ? ` (was ${(r.oldPriceCents / 100).toFixed(2)} EUR)` : ""}\n   ${r.url}`,
        )
        .join("\n");
      return `\n${store?.name ?? k} (storeKey "${k}"):\n${items}\n`;
    })
    .join("");
  return `These jewellery pieces are already on this Space's shop and were on sale when they were added. Re-check each one at its store and report whether it is STILL on sale, by calling the saveSaleCheck action of this Space once with every piece you could verify. A piece stays on the shop as long as it is on sale; only a piece you report as outdated is removed, so never guess.

Pieces to re-check:
${sections}
Rules:
- For each piece, open its product page (or find it on the store's outlet/soldes listing if that clearly shows its current price and discount) and decide:
  - status "on_sale": still available to buy AND still discounted (a crossed-out old price, or clearly marked outlet/soldes price; on Zalando: a "Prix médian / Prix habituel / Prix de référence : X € -Y%" line, where X is the old price) AND current price under 50 EUR. Give priceEur (current price, number) and oldPriceEur (crossed-out price, number, or null if the site shows none).
  - status "outdated": the sale has ended (back to full price with no discount), OR the current price is 50 EUR or more, OR it is sold out / no longer available, OR the product page is gone (404, or redirects to the homepage or a category page). Give priceEur if the page shows a current price, otherwise omit it.
- If you cannot tell (page will not load, bot check, price not visible), OMIT the piece entirely — omitted pieces stay on the shop and are re-checked on the next refresh. Never report "outdated" on a guess.
- Give url exactly as listed above for each piece, grouped under its storeKey.
- Never invent a price. Call saveSaleCheck once with all stores you checked; omit a store entirely if you could not check any of its pieces.`;
}

// Customer-facing product shape. Deliberately contains NO store name,
// store URL, EUR price or discount — those never leave the server.
const productOut = z.object({
  // Stable per-product page id derived from the product URL; the stored
  // URL never changes on refresh, so the page link keeps working.
  slug: z.string(),
  titleKa: z.string(),
  category: z.string(),
  // Customer price in whole Georgian lari; null until an EUR/GEL rate
  // has been fetched (the shop then shows an honest "price on request").
  priceGel: z.number().nullable(),
  image: z.string().nullable(),
  descriptionKa: z.string().nullable(),
  // Weight / dimensions in cm / size as published by the store; null with
  // specsChecked=true means the store does not publish that value.
  weight: z.string().nullable(),
  dimensionsCm: z.string().nullable(),
  size: z.string().nullable(),
  specsChecked: z.boolean(),
  // Store-published data in Georgian, minus rows that reveal sourcing;
  // null value = not published.
  details: z.array(z.object({ label: z.string(), value: z.string().nullable() })),
});

// Detail rows kept internal: they would tell customers where the piece
// is bought or identify the source store.
const HIDDEN_DETAIL_LABELS = new Set([
  "მიწოდება საფრანგეთში",
  "დაბრუნების პირობები",
  "რეფერენსი (SKU)",
  "კოლექცია",
  "UVC კოდი",
]);

type ProductRow = typeof schema.products.$inferSelect;

function parseDetails(detailsKa: string | null): { label: string; value: string | null }[] {
  if (!detailsKa) return [];
  try {
    const parsed: unknown = JSON.parse(detailsKa);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const { label, value } = entry as { label?: unknown; value?: unknown };
      if (typeof label !== "string" || !label.trim()) return [];
      return [{ label, value: typeof value === "string" && value.trim() ? value : null }];
    });
  } catch {
    return [];
  }
}

function customerTitleKa(row: ProductRow): string {
  return row.titleKa?.trim() ? row.titleKa : row.category;
}

async function productToOut(
  ctx: Ctx,
  row: ProductRow,
  s: ShopSettings,
): Promise<z.infer<typeof productOut>> {
  return {
    slug: hashOf(row.url),
    titleKa: customerTitleKa(row),
    category: row.category,
    priceGel: customerPriceGel(row, s),
    image: row.imageBlobKey ? await ctx.blobs.getUrl(row.imageBlobKey).catch(() => null) : null,
    descriptionKa: row.descriptionKa,
    weight: row.weight,
    dimensionsCm: row.dimensionsCm,
    size: row.size,
    specsChecked: row.specsCheckedAt != null,
    details: parseDetails(row.detailsKa).filter((d) => !HIDDEN_DETAIL_LABELS.has(d.label)),
  };
}

function fallbackDescriptionKa(row: ProductRow): string {
  return `ეს არის ${row.category} — ${customerTitleKa(row)}. დეტალური მახასიათებლები ქვემოთაა მითითებული; შეკვეთისთვის შეავსე ფორმა და დაგიკავშირდებით.`;
}

async function generateDescriptionKa(ctx: Ctx, row: ProductRow): Promise<string> {
  const result = await ctx.inference.complete(
    `დაწერე სამკაულის აღწერა ქართულად, 2-4 წინადადება, ონლაინ მაღაზიის პროდუქტის გვერდისთვის.

ცნობილი ფაქტები (მხოლოდ ესენი გამოიყენე):
- კატეგორია: ${row.category}
- პროდუქტის ორიგინალი სახელი: ${row.title}

წესები: სახელი თარგმნე და ახსენი ქართულად (ფერი, მასალა, მოტივი მხოლოდ მაშინ, როცა სახელში წერია — მაგ. doré = ოქროსფერი/მოოქროვილი, argent = ვერცხლი, perle = მარგალიტი, cristal = კრისტალი). არ გამოიგონო მასალა, ქვა, ზომა, სიგრძე ან თვისება, რომელიც სახელში არ წერია. არ ახსენო ბრენდი, მაღაზია, ფასი ან ფასდაკლება. არ დაწერო მიწოდებაზე, გარანტიაზე ან საჩუქრის შეფუთვაზე.`,
    { schema: z.object({ descriptionKa: z.string().trim().min(20).max(1200) }) },
  );
  return result.descriptionKa;
}

async function generateTitleKa(ctx: Ctx, row: ProductRow): Promise<string> {
  const result = await ctx.inference.complete(
    `თარგმნე სამკაულის სახელი ქართულად მოკლე სათაურად ონლაინ მაღაზიისთვის (მაქსიმუმ 8 სიტყვა). ორიგინალი სახელი: „${row.title}“, კატეგორია: ${row.category}. არ ახსენო ბრენდი ან მაღაზია. მხოლოდ ის დაწერე, რაც სახელში წერია (ფერი, მასალა, მოტივი); არაფერი გამოიგონო.`,
    { schema: z.object({ titleKa: z.string().trim().min(3).max(120) }) },
  );
  return result.titleKa;
}

// --- AI advisor (admin only) ---------------------------------------------
// Per product: suggested GEL selling price + profit, similar products /
// competitors in Georgia (real web search), uniqueness and profitability
// assessment, and a ready Georgian ad text. Cached on the product row.

const aiAnalysisSchema = z.object({
  suggestedPriceGel: z.number().int().min(1).max(2000),
  priceReasonKa: z.string().trim().min(10).max(600),
  uniquenessScore: z.number().int().min(1).max(10),
  uniquenessKa: z.string().trim().min(10).max(600),
  profitabilityKa: z.string().trim().min(10).max(600),
  competitors: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        priceGel: z.number().positive().max(100000).nullable(),
        url: z.string().url().max(1000),
      }),
    )
    .max(6),
  competitorsNoteKa: z.string().trim().min(5).max(600),
  adTextKa: z.string().trim().min(20).max(1200),
});

type AiAnalysis = z.infer<typeof aiAnalysisSchema> & {
  costGel: number | null;
  profitGel: number | null;
  defaultPriceGel: number | null;
  analyzedAt: string;
};

function parseAiAnalysis(raw: string | null): AiAnalysis | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AiAnalysis;
    if (typeof parsed.suggestedPriceGel !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

interface SearchHit {
  title: string;
  url: string;
  source: string | null;
  snippet: string;
}

async function searchGeorgianMarket(ctx: Ctx, query: string): Promise<SearchHit[]> {
  try {
    const res = await ctx.tool.web_search(query, {});
    const content = res.content as
      | { results?: { title: string; url: string | null; source: string | null; snippet: string | null }[] }
      | null
      | undefined;
    return (content?.results ?? [])
      .filter((r) => r.url)
      .map((r) => ({
        title: r.title,
        url: r.url as string,
        source: r.source,
        snippet: (r.snippet ?? "").slice(0, 600),
      }));
  } catch {
    return [];
  }
}

async function analyzeProductRow(ctx: Ctx, row: ProductRow): Promise<AiAnalysis> {
  const s = await loadSettings(ctx);
  const costGel = s.eurGelRate
    ? Math.round((row.priceCents / 100) * s.eurGelRate)
    : null;
  const defaultPrice = priceGel(row.priceCents, s);
  const brand = row.storeName.replace(/ Paris$/, "");
  const titleKa = customerTitleKa(row);

  const [brandHits, similarHits] = await Promise.all([
    searchGeorgianMarket(ctx, `${brand} ${row.category} საქართველო ფასი ლარი ყიდვა`),
    searchGeorgianMarket(ctx, `${titleKa} მსგავსი სამკაული საქართველო ონლაინ მაღაზია ფასი`),
  ]);
  // Keep Georgian-market hits: .ge domains or snippets priced in lari.
  const seen = new Set<string>();
  const hits = [...brandHits, ...similarHits].filter((h) => {
    if (seen.has(h.url)) return false;
    seen.add(h.url);
    const host = (() => {
      try {
        return new URL(h.url).hostname.toLowerCase();
      } catch {
        return "";
      }
    })();
    return host.endsWith(".ge") || /ლარი|₾|\bGEL\b/.test(h.snippet);
  }).slice(0, 10);

  const hitsText = hits.length
    ? hits
        .map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet.replace(/\s+/g, " ").slice(0, 400)}`)
        .join("\n")
    : "(ქართულ ბაზარზე მსგავსი პროდუქტი ძიებაში ვერ მოიძებნა)";

  const result = await ctx.inference.complete(
    `შენ ხარ სამკაულების ონლაინ მაღაზიის მფლობელის მრჩეველი. მფლობელი პარიზში ყიდულობს ფასდაკლებულ სამკაულებს მხოლოდ შეკვეთისა და წინასწარი გადახდის შემდეგ და აგზავნის საქართველოში. გააანალიზე ერთი პროდუქტი და უპასუხე ქართულად.

პროდუქტი:
- ბრენდი/მაღაზია (მხოლოდ მფლობელისთვის, რეკლამაში არ ახსენო, თუ ბრენდი ცნობილია და გაყიდვას ეხმარება — მაშინ შეიძლება): ${row.storeName}
- ორიგინალი სახელი: ${row.title}
- ქართული სახელი: ${titleKa}
- კატეგორია: ${row.category}
- აღწერა: ${row.descriptionKa ?? "არ არის"}
- მაღაზიის ფასი პარიზში: ${(row.priceCents / 100).toFixed(2)} €${row.oldPriceCents ? ` (ძველი ფასი ${(row.oldPriceCents / 100).toFixed(2)} €, ფასდაკლება −${row.discountPct ?? "?"}%)` : ""}
- ევრო/ლარის კურსი: ${s.eurGelRate ?? "უცნობი"}
- მფლობელის თვითღირებულება (მაღაზიის ფასი კურსით, მიწოდების გარეშე): ${costGel !== null ? `${costGel} ₾` : "უცნობი"}
- ნაგულისხმევი გასაყიდი ფასი (+${s.markupPct}%): ${defaultPrice !== null ? `${defaultPrice} ₾` : "უცნობი"}

ქართული ბაზრის ძიების შედეგები (მსგავსი პროდუქტები/კონკურენტები):
${hitsText}

დავალებები:
1. suggestedPriceGel: შემოთავაზებული გასაყიდი ფასი ლარში (მთელი რიცხვი). გაითვალისწინე: თვითღირებულება, კონკურენტების ფასები საქართველოში (თუ მოიძებნა), ბრენდის ცნობადობა და ის, რომ ამანათი 300 ლარზე ნაკლები უნდა დარჩეს, რომ საბაჟო გადასახადი არ დაემატოს — ამიტომ ფასი, როგორც წესი, 290 ₾-ს არ უნდა აღემატებოდეს. ფასი უნდა ტოვებდეს რეალურ მოგებას მიწოდების ხარჯის გათვალისწინებითაც.
2. priceReasonKa: მოკლედ რატომ ეს ფასი და რამდენ მოგებას ტოვებს თვითღირებულებასთან შედარებით.
3. uniquenessScore (1-10) და uniquenessKa: რამდენად უნიკალურია ეს ნივთი ქართული ბაზრისთვის; აქვს თუ არა კონკურენტს იგივე ან ძალიან მსგავსი. მხოლოდ ძიების შედეგებს დაეყრდენი — თუ მსგავსი ვერ მოიძებნა, ასე თქვი.
4. profitabilityKa: რამდენად მომგებიანი და გაყიდვადი შეიძლება იყოს, რა რისკებია.
5. competitors: ძიებიდან მხოლოდ რეალური ქართული გამყიდველები მსგავსი პროდუქტით — სახელი, ფასი ლარში (თუ სნიპეტში წერია; თუ არა, null) და ზუსტი ბმული ძიებიდან. არაფერი გამოიგონო; თუ არ არის, ცარიელი სია.
6. competitorsNoteKa: ერთი-ორი წინადადება კონკურენციაზე; თუ მსგავსი საქართველოში ვერ მოიძებნა, პატიოსნად დაწერე ეს.
7. adTextKa: მზა სარეკლამო ტექსტი სოციალური ქსელისთვის (TikTok/Instagram/Facebook), ქართულად, ამ ნივთზე მორგებული, ჰეშთეგებით. სამიზნე აუდიტორია ორია: (ა) მამაკაცები, რომლებსაც ქალისთვის განსხვავებული, უცხო სამკაულის ჩუქება სურთ — აქცენტი: გააოცე, პირდაპირ პარიზიდან, სასაჩუქრე შეფუთვა; (ბ) ქალები, რომლებსაც საკუთარი თავისთვის განსხვავებული სამკაული სურთ პირდაპირ პარიზიდან — აქცენტი: ასეთი საქართველოში სხვას არ ექნება. ბრენდია „სამკაული პარიზიდან“, სლოგანი: „იგრძენი პარიზის ელეგანტურობა“ — გამოიყენე. არ ახსენო, სად იყიდება პარიზში და არც ევროს ფასი.`,
    { schema: aiAnalysisSchema, timeout_secs: 120 },
  );

  const analysis: AiAnalysis = {
    ...result,
    competitors: result.competitors.filter((c) => hits.some((h) => h.url === c.url)),
    costGel,
    profitGel: costGel !== null ? result.suggestedPriceGel - costGel : null,
    defaultPriceGel: defaultPrice,
    analyzedAt: new Date().toISOString(),
  };
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.products)
    .set({ aiAnalysisKa: JSON.stringify(analysis), aiAnalyzedAt: new Date() })
    .where(eq(schema.products.id, row.id))
    .catch(() => undefined);
  return analysis;
}

// --- Video-ad package (admin only) ---------------------------------------
// Ready-to-generate vertical promo video (TikTok/Instagram/Facebook Reels)
// presented by one of the two brand-face avatars.

const videoAdSchema = z.object({
  scriptKa: z.string().trim().min(30).max(2000),
  voiceoverKa: z.string().trim().min(20).max(800),
  onScreenTextKa: z.string().trim().min(3).max(200),
  captionKa: z.string().trim().min(20).max(1000),
});

type VideoAd = z.infer<typeof videoAdSchema> & {
  presenter: number;
  generatedAt: string;
};

function parseVideoAd(raw: string | null): VideoAd | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as VideoAd;
    if (typeof parsed.voiceoverKa !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

const detailsKaInput = z
  .array(
    z.object({
      label: z.string().trim().min(1).max(80),
      value: z.string().trim().min(1).max(600).nullable().optional(),
    }),
  )
  .max(30)
  .nullable()
  .optional();

function detailsToJson(details: z.infer<typeof detailsKaInput>): string | null {
  if (!details || details.length === 0) return null;
  return JSON.stringify(details.map((d) => ({ label: d.label, value: d.value ?? null })));
}

export const Actions = {
  listProducts: defineAction({
    description:
      "Lists the shop's jewellery pieces for customers (photo, Georgian name and description, price in GEL) with categories and refresh status; isOwner tells the client whether to show the admin entrance.",
    request: z.object({}),
    response: z.object({
      products: z.array(productOut),
      categories: z.array(z.object({ name: z.string(), count: z.number() })),
      // No brand-face names here: customers see the two women without
      // names (owner asked to remove them); names stay admin-only.
      isOwner: z.boolean(),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db
        .select()
        .from(schema.products)
        .orderBy(asc(schema.products.category), asc(schema.products.priceCents));
      const products = await Promise.all(rows.map((row) => productToOut(ctx, row, s)));
      const categoryNames = [...new Set(rows.map((r) => r.category))];
      return {
        products,
        categories: categoryNames.map((name) => ({
          name,
          count: rows.filter((r) => r.category === name).length,
        })),
        isOwner: isOwner(ctx),
        status: await refreshStatus(ctx, AGENT_KEY),
      };
    },
  }),

  getProduct: defineAction({
    description:
      "Returns one jewellery piece by its product-page slug for customers, with its Georgian description (written and stored on first view when missing) and GEL price.",
    request: z.object({ slug: z.string().trim().min(1).max(64) }),
    response: z.object({ product: productOut.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db.select().from(schema.products);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) return { product: null };
      if (!row.descriptionKa) {
        try {
          row.descriptionKa = await generateDescriptionKa(ctx, row);
          // Cache it for the next view; a viewer who cannot write still
          // gets the text in this response.
          await db
            .update(schema.products)
            .set({ descriptionKa: row.descriptionKa })
            .where(eq(schema.products.id, row.id))
            .catch(() => undefined);
        } catch {
          row.descriptionKa = fallbackDescriptionKa(row);
        }
      }
      return { product: await productToOut(ctx, row, s) };
    },
  }),

  completeProductPages: defineAction({
    description:
      "Completes every stored product page: writes a Georgian description where missing, fetches the current store photo where missing, and collects weight, dimensions in cm and size from the store page where not yet checked.",
    request: z.object({}),
    response: z.object({
      descriptionsFilled: z.number(),
      photosFilled: z.number(),
      specsToCheck: z.number(),
      remaining: z.number(),
    }),
    async handler(ctx) {
      assertCanRefresh(ctx);
      const db = ctx.db<typeof schema>();
      const allRows = await db.select().from(schema.products);
      const rows = allRows.filter((r) => !r.descriptionKa || !r.imageBlobKey || !r.titleKa);
      const specsRows = allRows.filter((r) => !r.specsCheckedAt || !r.detailsKa).slice(0, 40);
      let descriptionsFilled = 0;
      let photosFilled = 0;
      let remaining = 0;
      const photoless: ProductRow[] = [];
      for (let i = 0; i < rows.length; i += 6) {
        const chunk = rows.slice(i, i + 6);
        await Promise.all(
          chunk.map(async (row) => {
            const store = STORES.find((st) => st.key === row.storeKey);
            if (!row.imageBlobKey && store) {
              const holder: PhotoHolder = {
                url: row.url,
                imageUrl: row.imageUrl,
                imageBlobKey: null,
              };
              if (await ensurePhoto(ctx, store, holder)) {
                row.imageUrl = holder.imageUrl;
                row.imageBlobKey = holder.imageBlobKey;
                photosFilled += 1;
              }
            }
            if (!row.descriptionKa) {
              try {
                row.descriptionKa = await generateDescriptionKa(ctx, row);
                descriptionsFilled += 1;
              } catch {
                // Leave it for the lazy first-view generation on its page.
              }
            }
            if (!row.titleKa) {
              try {
                row.titleKa = await generateTitleKa(ctx, row);
              } catch {
                // Category name stands in until the next completion pass.
              }
            }
            await db
              .update(schema.products)
              .set({
                descriptionKa: row.descriptionKa,
                titleKa: row.titleKa,
                imageUrl: row.imageUrl,
                imageBlobKey: row.imageBlobKey,
              })
              .where(eq(schema.products.id, row.id))
              .catch(() => undefined);
            if (!row.descriptionKa || !row.imageBlobKey) remaining += 1;
            if (!row.imageBlobKey) photoless.push(row);
          }),
        );
      }
      if (photoless.length > 0) {
        // Some stores block the server's own page fetch; the browsing agent
        // can still open those product pages and bring the photos over.
        const lines = photoless
          .map((row, i) => `${i + 1}. ${row.storeName} — ${row.title}\n   ${row.url}`)
          .join("\n");
        await ctx.agent
          .spawnTask(
            `These discounted jewellery pieces on this Space are missing their product photos because the store blocked the server's fetch. Open each product page below, find the main product photo, and save the photos by calling the savePhotos action of this Space once with every piece you could get a photo for.\n\n${lines}\n\nRules:\n- For each piece give url exactly as listed above and imageUrl copied byte-for-byte from the product page (the direct photo file URL) — never change its host, path, file extension or query parameters, and never construct one from the product name.\n- Only the main product photo of that exact piece, not a logo, banner or another product.\n- If a page will not open or shows no photo, omit that piece.`,
            { expectsAction: "savePhotos" },
          )
          .catch(() => undefined);
      }
      if (specsRows.length > 0) {
        // Weight, dimensions and size live on each store product page (when
        // the store publishes them at all), so the browsing agent collects
        // them and saves through saveSpecs.
        const lines = specsRows
          .map((row, i) => `${i + 1}. ${row.storeName} — ${row.title}\n   ${row.url}`)
          .join("\n");
        await ctx.agent
          .spawnTask(
            `These discounted jewellery pieces on this Space need ALL the data their store product pages publish — weight, dimensions, size and every other stated detail — for their product pages here. Open each product page below, read everything the store publishes about the piece and the purchase, and save the results by calling the saveSpecs action of this Space once with every piece you checked.\n\n${lines}\n\nRules:\n- For each piece give url exactly as listed above, plus weight, dimensionsCm, size and detailsKa (always include all of them, null when the store does not publish the value).\n- weight: exactly as the page states it (poids), formatted in Georgian, e.g. "12 გ" (convert kg to grams). Many stores do not publish weight — then null. Never estimate weight from the photo, material or size.\n- dimensionsCm: dimensions in centimetres as the page states them, with Georgian labels, e.g. "სიგრძე 42 სმ", "დიამეტრი 1.2 სმ", "კულონი 2 × 1.5 სმ", "სამაჯური 17 სმ". Convert millimetres to centimetres (15 mm = 1.5 სმ). Include every dimension the page gives. Null if the page gives none — never estimate from the photo.\n- size: the size as the store labels it (taille), e.g. ring size "54" or "M". A plain length in cm belongs in dimensionsCm, not here. Null if the store gives no labelled size.\n${DETAILS_RULES}\n- Include a piece even when every value is null, so it is marked checked. Omit a piece only if its page will not open at all.`,
            { expectsAction: "saveSpecs" },
          )
          .catch(() => undefined);
      }
      ctx.invalidateQueries();
      return { descriptionsFilled, photosFilled, specsToCheck: specsRows.length, remaining };
    },
  }),

  savePhotos: defineAction({
    description:
      "Saves store product photos for stored products that are missing one, verifying and downloading each photo before storing it.",
    request: z.object({
      photos: z
        .array(
          z.object({
            url: z.string().url().max(1000),
            imageUrl: z.string().url().max(1000),
          }),
        )
        .max(40),
    }),
    response: z.object({ saved: z.number() }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      let saved = 0;
      for (const photo of args.photos) {
        const row = rows.find((r) => r.url === photo.url && !r.imageBlobKey);
        const store = row ? STORES.find((st) => st.key === row.storeKey) : undefined;
        if (!row || !store) continue;
        const holder: PhotoHolder = { url: row.url, imageUrl: photo.imageUrl, imageBlobKey: null };
        if (await ensurePhoto(ctx, store, holder)) {
          await db
            .update(schema.products)
            .set({ imageUrl: holder.imageUrl, imageBlobKey: holder.imageBlobKey })
            .where(eq(schema.products.id, row.id));
          saved += 1;
        }
      }
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  saveSpecs: defineAction({
    description:
      "Saves weight, dimensions in cm, size and all other store-published product data (in Georgian) collected from store product pages for stored products; a null value means the store does not publish it.",
    request: z.object({
      specs: z
        .array(
          z.object({
            url: z.string().url().max(1000),
            weight: z.string().trim().min(1).max(200).nullable().optional(),
            dimensionsCm: z.string().trim().min(1).max(300).nullable().optional(),
            size: z.string().trim().min(1).max(200).nullable().optional(),
            detailsKa: detailsKaInput,
          }),
        )
        .max(40),
    }),
    response: z.object({ saved: z.number() }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      let saved = 0;
      for (const entry of args.specs) {
        const row = rows.find((r) => r.url === entry.url);
        if (!row) continue;
        await db
          .update(schema.products)
          .set({
            weight: entry.weight ?? null,
            dimensionsCm: entry.dimensionsCm ?? null,
            size: entry.size ?? null,
            detailsKa: detailsToJson(entry.detailsKa) ?? row.detailsKa,
            specsCheckedAt: new Date(),
          })
          .where(eq(schema.products.id, row.id));
        saved += 1;
      }
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  refreshShop: defineAction({
    description:
      "Starts a background refresh of all eleven stores/brands (Agatha, Swarovski, Thomas Sabo, Zag, Pandora, Satellite, Nilaï, Balaboosté, COACH, DKNY, Kate Spade): new discounted jewellery under 50 EUR is added to the shop, and stored pieces are re-checked — a piece stays as long as it is still on sale and is removed only when outdated.",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx) {
      assertCanRefresh(ctx);
      // Fresh EUR/GEL rate first, so GEL prices recalculate with the
      // current rate even before the store check returns.
      await fetchAndStoreRate(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.products);
      const existingByStore = new Map<string, ProductRow[]>();
      for (const row of existing) {
        const list = existingByStore.get(row.storeKey) ?? [];
        list.push(row);
        existingByStore.set(row.storeKey, list);
      }
      const [firstGroup = [], ...otherGroups] = STORE_GROUPS;
      const status = await startBackgroundRefresh(ctx, AGENT_KEY, {
        message: agentMessage(firstGroup, existingByStore),
        expectsAction: "saveAgentProducts",
        label: "მაღაზიების ფასდაკლებები",
        timeoutMs: 300_000,
      }).catch(() => refreshStatus(ctx, AGENT_KEY));
      // The other store groups in parallel; each save adds to its own stores.
      for (const group of otherGroups) {
        await ctx.agent
          .spawnTask(agentMessage(group, existingByStore), {
            expectsAction: "saveAgentProducts",
          })
          .catch(() => undefined);
      }
      // Re-check stored pieces, longest-unconfirmed first: still on sale
      // stays (with its current price), outdated is removed. Pieces the
      // agent cannot verify are omitted and stay for the next refresh.
      const checkByStore = new Map<string, ProductRow[]>();
      for (const [storeKey, rows] of existingByStore) {
        const sorted = [...rows].sort(
          (a, b) =>
            (a.lastSeenOnSaleAt ?? a.fetchedAt).getTime() -
            (b.lastSeenOnSaleAt ?? b.fetchedAt).getTime(),
        );
        checkByStore.set(storeKey, sorted.slice(0, SALE_CHECK_PER_STORE));
      }
      for (const storeKeys of STORE_GROUPS) {
        if (storeKeys.some((k) => (checkByStore.get(k) ?? []).length > 0)) {
          await ctx.agent
            .spawnTask(saleCheckMessage(storeKeys, checkByStore), {
              expectsAction: "saveSaleCheck",
            })
            .catch(() => undefined);
        }
      }
      // AI advisor analyses for pieces that do not have one yet, a few
      // per refresh so the daily run stays bounded; the rest fill in on
      // later refreshes or on demand from admin.
      try {
        const db = ctx.db<typeof schema>();
        const rows = await db.select().from(schema.products);
        for (const row of rows.filter((r) => !r.aiAnalysisKa).slice(0, 3)) {
          await analyzeProductRow(ctx, row).catch(() => undefined);
        }
      } catch {
        // Analysis never blocks the refresh itself.
      }
      ctx.invalidateQueries();
      return { status };
    },
  }),

  saveAgentProducts: defineAction({
    description:
      "Adds new discounted jewellery under 50 EUR collected from the eleven stores/brands to the shop; pieces already stored are updated in place and nothing is removed here — removal happens only through saveSaleCheck when a piece is outdated.",
    request: z.object({
      stores: z
        .array(
          z.object({
            storeKey: z.enum(["agatha", "swarovski", "thomas-sabo", "zag", "pandora", "satellite", "nilai", "balabooste", "coach", "dkny", "kate-spade"]),
            deals: z
              .array(
                z.object({
                  title: z.string().trim().min(1).max(300),
                  titleKa: z.string().trim().min(3).max(200).nullable().optional(),
                  priceEur: z.number().positive().lt(50),
                  oldPriceEur: z.number().positive().max(5000).nullable().optional(),
                  url: z.string().url().max(1000),
                  imageUrl: z.string().url().max(1000).nullable().optional(),
                  descriptionKa: z.string().trim().min(10).max(1500).nullable().optional(),
                  weight: z.string().trim().min(1).max(200).nullable().optional(),
                  dimensionsCm: z.string().trim().min(1).max(300).nullable().optional(),
                  size: z.string().trim().min(1).max(200).nullable().optional(),
                  detailsKa: detailsKaInput,
                }),
              )
              .max(12),
          }),
        )
        .max(11),
    }),
    response: z.object({ status: refreshStatusSchema, saved: z.number() }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const cleaned: { store: StoreDef; deals: ProductInput[] }[] = [];
      for (const entry of args.stores) {
        const store = STORES.find((s) => s.key === entry.storeKey);
        if (!store) continue;
        const seen = new Set<string>();
        const deals: ProductInput[] = [];
        for (const d of entry.deals) {
          let host = "";
          try {
            host = new URL(d.url).hostname.toLowerCase();
          } catch {
            continue;
          }
          const allowed = store.hosts.some((h) => host === h || host.endsWith(`.${h}`));
          if (!allowed || seen.has(productIdentity(d.url))) continue;
          // Shared-retailer brands (COACH/DKNY/Kate Spade on Zalando):
          // the title must name the brand, so no other Zalando brand
          // can be saved under this storeKey.
          if (store.brand && !d.title.toLowerCase().includes(store.brand)) continue;
          if (!isJewellery(d.title)) continue;
          seen.add(productIdentity(d.url));
          const old = d.oldPriceEur && d.oldPriceEur > d.priceEur ? d.oldPriceEur : null;
          deals.push({
            storeKey: store.key,
            storeName: store.name,
            title: d.title,
            titleKa: d.titleKa ?? null,
            category: categoryOf(d.title),
            priceCents: Math.round(d.priceEur * 100),
            oldPriceCents: old ? Math.round(old * 100) : null,
            discountPct: old ? Math.round((1 - d.priceEur / old) * 100) : null,
            url: d.url,
            imageUrl: d.imageUrl && imageHostAllowed(store, d.imageUrl) ? d.imageUrl : null,
            imageBlobKey: null,
            descriptionKa: d.descriptionKa ?? null,
            weight: d.weight ?? null,
            dimensionsCm: d.dimensionsCm ?? null,
            size: d.size ?? null,
            // Marked checked only when the agent actually reported the spec
            // fields; otherwise the backfill collects them later.
            specsCheckedAt:
              "weight" in d || "dimensionsCm" in d || "size" in d || "detailsKa" in d ? new Date() : null,
            detailsKa: detailsToJson(d.detailsKa),
            priceGelOverride: null,
            aiAnalysisKa: null,
            aiAnalyzedAt: null,
            videoAdKa: null,
          });
        }
        deals.sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0) || a.priceCents - b.priceCents);
        cleaned.push({ store, deals: deals.slice(0, MAX_NEW_PER_STORE) });
      }
      await fetchAndStoreRate(ctx);
      let saved = 0;
      const status = await finishBackgroundRefresh(ctx, AGENT_KEY, {
        data: cleaned,
        label: "მაღაზიების ფასდაკლებები",
        isEmpty: (data) => data.length === 0,
        save: async (data) => {
          const db = ctx.db<typeof schema>();
          for (const { store, deals } of data) {
            const existing = await db
              .select()
              .from(schema.products)
              .where(eq(schema.products.storeKey, store.key));
            const byIdentity = new Map(existing.map((r) => [productIdentity(r.url), r]));
            // Photo fetch only where needed: a brand-new piece, or a
            // stored piece still missing its photo.
            await Promise.all(
              deals
                .filter((deal) => !byIdentity.get(productIdentity(deal.url))?.imageBlobKey)
                .map((deal) => ensurePhoto(ctx, store, deal)),
            );
            // A brand-new piece is never saved without its photo; a piece
            // already on the shop keeps its stored photo even if today's
            // fetch failed. Nothing is removed here: stored pieces the
            // agent did not report stay until a re-check finds them
            // outdated (saveSaleCheck), apart from the stale backstop.
            const savable = deals.filter(
              (deal) =>
                deal.imageBlobKey ||
                byIdentity.get(productIdentity(deal.url))?.imageBlobKey,
            );
            const { added, updated } = await mergeStoreProducts(ctx, store, savable);
            saved += added + updated;
            await purgeStaleProducts(ctx, store.key);
          }
        },
      });
      ctx.invalidateQueries();
      return { status, saved };
    },
  }),

  saveSaleCheck: defineAction({
    description:
      "Saves re-check results for stored shop pieces: a piece still on sale stays with its current EUR price and a fresh confirmation time; a piece reported outdated (sale ended, price at/above 50 EUR, sold out, page gone) is removed. Pieces not reported stay untouched.",
    request: z.object({
      stores: z
        .array(
          z.object({
            storeKey: z.enum(["agatha", "swarovski", "thomas-sabo", "zag", "pandora", "satellite", "nilai", "balabooste", "coach", "dkny", "kate-spade"]),
            checked: z
              .array(
                z.object({
                  url: z.string().url().max(1000),
                  status: z.enum(["on_sale", "outdated"]),
                  priceEur: z.number().positive().max(5000).nullable().optional(),
                  oldPriceEur: z.number().positive().max(5000).nullable().optional(),
                }),
              )
              .max(40),
          }),
        )
        .max(11),
    }),
    response: z.object({ kept: z.number(), removed: z.number() }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const db = ctx.db<typeof schema>();
      let kept = 0;
      let removed = 0;
      for (const entry of args.stores) {
        const store = STORES.find((s) => s.key === entry.storeKey);
        if (!store) continue;
        const existing = await db
          .select()
          .from(schema.products)
          .where(eq(schema.products.storeKey, store.key));
        const byIdentity = new Map(existing.map((r) => [productIdentity(r.url), r]));
        for (const check of entry.checked) {
          const row = byIdentity.get(productIdentity(check.url));
          if (!row) continue;
          // A current price at/above 50 EUR is outdated for this shop
          // even if the agent still calls it on sale.
          const outdated =
            check.status === "outdated" ||
            (check.priceEur != null && check.priceEur >= 50);
          if (outdated) {
            await deleteProductRow(ctx, row);
            byIdentity.delete(productIdentity(check.url));
            removed += 1;
            continue;
          }
          const priceCents =
            check.priceEur != null ? Math.round(check.priceEur * 100) : row.priceCents;
          const oldPriceCents =
            check.oldPriceEur != null && check.priceEur != null && check.oldPriceEur > check.priceEur
              ? Math.round(check.oldPriceEur * 100)
              : row.oldPriceCents;
          await db
            .update(schema.products)
            .set({
              priceCents,
              oldPriceCents,
              discountPct:
                oldPriceCents && oldPriceCents > priceCents
                  ? Math.round((1 - priceCents / oldPriceCents) * 100)
                  : row.discountPct,
              lastSeenOnSaleAt: new Date(),
            })
            .where(eq(schema.products.id, row.id));
          kept += 1;
        }
        removed += await purgeStaleProducts(ctx, store.key);
      }
      ctx.invalidateQueries();
      return { kept, removed };
    },
  }),

  submitOrder: defineAction({
    description:
      "Stores a customer's order request (name, phone, product) for the owner; the customer orders and pays first, then the owner buys the piece.",
    request: z.object({
      slug: z.string().trim().min(1).max(64),
      customerName: z.string().trim().min(2).max(100),
      phone: z.string().trim().min(5).max(30),
      comment: z.string().trim().max(500).nullable().optional(),
    }),
    response: z.object({ ok: z.boolean(), priceGel: z.number().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db.select().from(schema.products);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) throw new Error("პროდუქტი ვერ მოიძებნა — გვერდი განაახლე და თავიდან სცადე");
      const gel = customerPriceGel(row, s);
      if (gel === null) throw new Error("ფასი ჯერ დაზუსტების პროცესშია — მოგვიანებით სცადე");
      await db.insert(schema.orders).values({
        customerName: args.customerName,
        phone: args.phone,
        comment: args.comment?.trim() ? args.comment.trim() : null,
        productSlug: args.slug,
        productTitleKa: customerTitleKa(row),
        priceGel: gel,
        storeName: row.storeName,
        productUrl: row.url,
        priceEurCents: row.priceCents,
      });
      ctx.invalidateQueries();
      return { ok: true, priceGel: gel };
    },
  }),

  getAdmin: defineAction({
    description:
      "Owner-only admin data: order requests, markup percentage, EUR/GEL rate and its date, product count per store, and refresh status.",
    request: z.object({}),
    response: z.object({
      orders: z.array(
        z.object({
          id: z.number(),
          customerName: z.string(),
          phone: z.string(),
          comment: z.string().nullable(),
          productTitleKa: z.string(),
          priceGel: z.number(),
          storeName: z.string(),
          productUrl: z.string(),
          priceEur: z.number(),
          status: z.enum(["new", "handled"]),
          createdAt: z.string(),
        }),
      ),
      markupPct: z.number(),
      eurGelRate: z.number().nullable(),
      rateDate: z.string().nullable(),
      stores: z.array(z.object({ name: z.string(), count: z.number() })),
      brand: z.object({
        avatar1Name: z.string(),
        avatar1Role: z.string(),
        avatar2Name: z.string(),
        avatar2Role: z.string(),
      }),
      productCount: z.number(),
      // Owner's internal discounts site link, stored in settings by the
      // owner and served only to the owner (assertOwner above).
      internalSiteUrl: z.string().nullable(),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const orderRows = await db.select().from(schema.orders).orderBy(desc(schema.orders.id));
      const productRows = await db.select().from(schema.products);
      return {
        orders: orderRows.map((o) => ({
          id: o.id,
          customerName: o.customerName,
          phone: o.phone,
          comment: o.comment,
          productTitleKa: o.productTitleKa,
          priceGel: o.priceGel,
          storeName: o.storeName,
          productUrl: o.productUrl,
          priceEur: o.priceEurCents / 100,
          status: o.status,
          createdAt: o.createdAt.toISOString(),
        })),
        markupPct: s.markupPct,
        eurGelRate: s.eurGelRate,
        rateDate: s.rateDate,
        stores: STORES.map((store) => ({
          name: store.name,
          count: productRows.filter((r) => r.storeKey === store.key).length,
        })),
        brand: {
          avatar1Name: s.avatar1Name,
          avatar1Role: s.avatar1Role,
          avatar2Name: s.avatar2Name,
          avatar2Role: s.avatar2Role,
        },
        productCount: productRows.length,
        internalSiteUrl: s.internalSiteUrl,
        status: await refreshStatus(ctx, AGENT_KEY),
      };
    },
  }),

  setInternalSiteUrl: defineAction({
    description:
      "Owner-only: saves the owner's internal discounts site link (empty clears it); shown only in the admin area.",
    request: z.object({ url: z.string().trim().max(500) }),
    response: z.object({ internalSiteUrl: z.string().nullable() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const url = args.url.trim();
      if (url && !url.startsWith("https://")) {
        throw new Error("ბმული https://-ით უნდა იწყებოდეს");
      }
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
      if (existing[0]) {
        await db
          .update(schema.settings)
          .set({ internalSiteUrl: url || null })
          .where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values({ id: 1, internalSiteUrl: url || null });
      }
      return { internalSiteUrl: url || null };
    },
  }),

  setMarkup: defineAction({
    description:
      "Owner-only: sets the markup percentage added to the store EUR price before converting to GEL (default 100%).",
    request: z.object({ markupPct: z.number().min(0).max(1000) }),
    response: z.object({ markupPct: z.number() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
      if (existing[0]) {
        await db
          .update(schema.settings)
          .set({ markupPct: args.markupPct })
          .where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values({ id: 1, markupPct: args.markupPct });
      }
      ctx.invalidateQueries();
      return { markupPct: args.markupPct };
    },
  }),

  setOrderStatus: defineAction({
    description: "Owner-only: marks an order request as handled or back to new.",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["new", "handled"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.orders)
        .set({ status: args.status })
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getAdminProducts: defineAction({
    description:
      "Owner-only: every shop product with internal sourcing data (store, EUR price), current GEL price, any owner price override and the cached AI advisor analysis.",
    request: z.object({}),
    response: z.object({
      products: z.array(
        z.object({
          slug: z.string(),
          titleKa: z.string(),
          title: z.string(),
          category: z.string(),
          storeName: z.string(),
          productUrl: z.string(),
          priceEur: z.number(),
          oldPriceEur: z.number().nullable(),
          discountPct: z.number().nullable(),
          image: z.string().nullable(),
          priceGel: z.number().nullable(),
          defaultPriceGel: z.number().nullable(),
          priceGelOverride: z.number().nullable(),
          videoPriority: z.boolean(),
          videoAd: z
            .object({
              presenter: z.number(),
              scriptKa: z.string(),
              voiceoverKa: z.string(),
              onScreenTextKa: z.string(),
              captionKa: z.string(),
              generatedAt: z.string(),
            })
            .nullable(),
          analysis: z
            .object({
              suggestedPriceGel: z.number(),
              priceReasonKa: z.string(),
              uniquenessScore: z.number(),
              uniquenessKa: z.string(),
              profitabilityKa: z.string(),
              competitors: z.array(
                z.object({
                  name: z.string(),
                  priceGel: z.number().nullable(),
                  url: z.string(),
                }),
              ),
              competitorsNoteKa: z.string(),
              adTextKa: z.string(),
              costGel: z.number().nullable(),
              profitGel: z.number().nullable(),
              defaultPriceGel: z.number().nullable(),
              analyzedAt: z.string(),
            })
            .nullable(),
        }),
      ),
    }),
    async handler(ctx) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db
        .select()
        .from(schema.products)
        .orderBy(asc(schema.products.category), asc(schema.products.priceCents));
      const products = await Promise.all(
        rows.map(async (row, index) => ({
          slug: hashOf(row.url),
          titleKa: customerTitleKa(row),
          title: row.title,
          category: row.category,
          storeName: row.storeName,
          productUrl: row.url,
          priceEur: row.priceCents / 100,
          oldPriceEur: row.oldPriceCents ? row.oldPriceCents / 100 : null,
          discountPct: row.discountPct,
          image: row.imageBlobKey
            ? await ctx.blobs.getUrl(row.imageBlobKey).catch(() => null)
            : null,
          priceGel: customerPriceGel(row, s),
          defaultPriceGel: priceGel(row.priceCents, s),
          priceGelOverride: row.priceGelOverride,
          // First five products are marked for promo-video creation first.
          videoPriority: index < 5,
          videoAd: parseVideoAd(row.videoAdKa),
          analysis: parseAiAnalysis(row.aiAnalysisKa),
        })),
      );
      return { products };
    },
  }),

  analyzeProduct: defineAction({
    description:
      "Owner-only: runs (or refreshes) the AI advisor analysis for one product — suggested GEL price and profit, similar products/competitors in Georgia, uniqueness, profitability and a ready Georgian ad text — and caches it.",
    request: z.object({ slug: z.string().trim().min(1).max(64) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) throw new Error("პროდუქტი ვერ მოიძებნა");
      await analyzeProductRow(ctx, row);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  analyzeMissing: defineAction({
    description:
      "Owner-only: runs the AI advisor analysis for up to `limit` products that do not have one yet; returns how many were analyzed and how many remain.",
    request: z.object({ limit: z.number().int().min(1).max(10).default(5) }),
    response: z.object({ analyzed: z.number(), remaining: z.number() }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      const missing = rows.filter((r) => !r.aiAnalysisKa);
      let analyzed = 0;
      for (const row of missing.slice(0, args.limit)) {
        try {
          await analyzeProductRow(ctx, row);
          analyzed += 1;
        } catch {
          // Leave it for the next pass.
        }
      }
      ctx.invalidateQueries();
      return { analyzed, remaining: missing.length - analyzed };
    },
  }),

  setProductPrice: defineAction({
    description:
      "Owner-only: accepts a selling price in GEL for one product (overriding the default markup for that piece only), or clears the override with null.",
    request: z.object({
      slug: z.string().trim().min(1).max(64),
      priceGel: z.number().int().min(1).max(100000).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) throw new Error("პროდუქტი ვერ მოიძებნა");
      await db
        .update(schema.products)
        .set({ priceGelOverride: args.priceGel })
        .where(eq(schema.products.id, row.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  generateVideoAd: defineAction({
    description:
      "Owner-only: generates (or regenerates) the video-ad package for one product — vertical Reels/TikTok script presented by a brand-face avatar, exact Georgian voiceover text, on-screen price text and caption with hashtags — and caches it.",
    request: z.object({ slug: z.string().trim().min(1).max(64) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db.select().from(schema.products);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) throw new Error("პროდუქტი ვერ მოიძებნა");
      const gel = customerPriceGel(row, s);
      // Alternate presenters across products so both brand faces appear.
      const presenter = (parseInt(hashOf(row.url), 36) % 2) + 1;
      const presenterName = presenter === 1 ? s.avatar1Name : s.avatar2Name;
      const result = await ctx.inference.complete(
        `შეადგინე მოკლე ვერტიკალური სარეკლამო ვიდეოს პაკეტი (TikTok / Instagram / Facebook Reels, 15-25 წამი) სამკაულისთვის. ვიდეოში ელეგანტური ქალბატონი (${presenterName}, ბრენდის წარმომადგენელი) წარმოადგენს ნივთს პარიზის ბუტიკში, ეკრანზე ჩანს ფასი ლარში, ქალის სასიამოვნო ხმით ქართული გახმოვანება მაყურებელს ყიდვისკენ მოუწოდებს. ყველაფერი ქართულად.

ნივთი:
- ქართული სახელი: ${customerTitleKa(row)}
- კატეგორია: ${row.category}
- აღწერა: ${row.descriptionKa ?? "არ არის"}
- ფასი: ${gel !== null ? `${gel} ₾` : "ფასი მოთხოვნით"}

სამიზნე აუდიტორია ორია: (ა) მამაკაცები, რომლებსაც ქალისთვის განსხვავებული, უცხო სამკაულის ჩუქება სურთ — გააოცე ის, პირდაპირ პარიზიდან, სასაჩუქრე შეფუთვა; (ბ) ქალები, რომლებსაც საკუთარი თავისთვის განსხვავებული სამკაული სურთ პირდაპირ პარიზიდან — ასეთი საქართველოში სხვას არ ექნება. ბრენდი: „სამკაული პარიზიდან“, სლოგანი: „იგრძენი პარიზის ელეგანტურობა“.

შეადგინე:
1. scriptKa: ვიდეოს სცენარი კადრების მიხედვით (რა ჩანს ეკრანზე, როგორ წარმოადგენს ${presenterName} ნივთს, სად ჩნდება ფასი) — ისე, რომ ვიდეო ამ ტექსტით გენერირდეს.
2. voiceoverKa: ზუსტი გახმოვანების ტექსტი ქართულად, ქალის ხმით, 15-25 წამზე გათვლილი, ორივე აუდიტორიას მიმართავს და ყიდვისკენ მოუწოდებს.
3. onScreenTextKa: ეკრანზე გამოსაჩენი მოკლე ტექსტი ფასით (მაგ. „${customerTitleKa(row)} — ${gel !== null ? `${gel} ₾` : ""} · პირდაპირ პარიზიდან“).
4. captionKa: პოსტის აღწერა TikTok/Instagram/Facebook-ისთვის ჰეშთეგებით.

არ ახსენო, რომელ მაღაზიაში იყიდება პარიზში, და არც ევროს ფასი.`,
        { schema: videoAdSchema, timeout_secs: 120 },
      );
      const videoAd: VideoAd = {
        ...result,
        presenter,
        generatedAt: new Date().toISOString(),
      };
      await db
        .update(schema.products)
        .set({ videoAdKa: JSON.stringify(videoAd) })
        .where(eq(schema.products.id, row.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setBrand: defineAction({
    description:
      "Owner-only: edits the two brand-face avatars' internal names and roles (admin control panel and video-ad presenter labels only; customers see the faces without names).",
    request: z.object({
      avatar1Name: z.string().trim().min(1).max(60),
      avatar1Role: z.string().trim().min(1).max(120),
      avatar2Name: z.string().trim().min(1).max(60),
      avatar2Role: z.string().trim().min(1).max(120),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
      if (existing[0]) {
        await db.update(schema.settings).set(args).where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values({ id: 1, markupPct: 100, ...args });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteOrder: defineAction({
    description: "Owner-only: deletes an order request.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.orders).where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
