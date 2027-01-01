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
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

const AGENT_KEY = "agent-deals";
// Refresh merges instead of replacing: new pieces are added, pieces already
// on the site stay while their sale lasts, and a piece is deleted only when
// a refresh re-checks it and confirms the sale ended. Each refresh asks the
// agent to re-check at most this many stored pieces per store (the ones
// checked longest ago first), so a growing store rotates through checks.
const RECHECK_PER_STORE = 20;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

interface StoreDef {
  key: string;
  name: string;
  hosts: string[];
}

// Every famous jewellery brand/store checked for discounts under 50 EUR:
// the original eight, the big French jewellery chains, famous French
// brands, and international fashion/jewellery brands with a French or EU
// store. A store with no current sale simply shows as empty until its
// soldes/outlet brings pieces under 50 EUR.
const STORES: StoreDef[] = [
  { key: "agatha", name: "Agatha Paris", hosts: ["agatha.fr", "agathaparis.com"] },
  { key: "swarovski", name: "Swarovski", hosts: ["swarovski.com"] },
  { key: "thomas-sabo", name: "Thomas Sabo", hosts: ["thomassabo.com"] },
  { key: "zag", name: "Zag Bijoux", hosts: ["zagbijoux.fr"] },
  { key: "pandora", name: "Pandora", hosts: ["pandora.net"] },
  { key: "satellite", name: "Satellite Paris", hosts: ["satelliteparis-boutique.com"] },
  { key: "nilai", name: "Nilaï Paris", hosts: ["nilai.fr"] },
  { key: "balabooste", name: "Balaboosté Paris", hosts: ["balabooste.com"] },
  // Famous French jewellery chains
  { key: "histoire-dor", name: "Histoire d'Or", hosts: ["histoiredor.com"] },
  { key: "marc-orian", name: "Marc Orian", hosts: ["marc-orian.com"] },
  { key: "maty", name: "Maty", hosts: ["maty.com"] },
  { key: "cleor", name: "Cleor", hosts: ["cleor.com"] },
  { key: "julien-dorcel", name: "Julien d'Orcel", hosts: ["juliendorcel.com"] },
  // Famous French brands
  { key: "les-nereides", name: "Les Néréides", hosts: ["lesnereides.com"] },
  { key: "les-georgettes", name: "Les Georgettes", hosts: ["lesgeorgettes.com"] },
  { key: "gas-bijoux", name: "Gas Bijoux", hosts: ["gasbijoux.com", "gasbijoux.fr"] },
  { key: "lou-yetu", name: "LÕU.YETU Paris", hosts: ["louyetu.fr"] },
  { key: "murat-paris", name: "Murat Paris", hosts: ["murat-paris.com"] },
  // International famous brands
  { key: "fossil", name: "Fossil", hosts: ["fossil.com"] },
  // Coach, DKNY and Kate Spade jewellery discounts in France surface mainly
  // on Zalando.fr (EUR prices with a median/reference old price); Coach and
  // Kate Spade also have official EU stores checked alongside.
  { key: "coach", name: "Coach", hosts: ["coach.com", "zalando.fr"] },
  { key: "dkny", name: "DKNY", hosts: ["zalando.fr"] },
  { key: "kate-spade", name: "Kate Spade", hosts: ["katespade.eu", "zalando.fr"] },
  { key: "michael-kors", name: "Michael Kors", hosts: ["michaelkors.fr", "michaelkors.com"] },
  { key: "daniel-wellington", name: "Daniel Wellington", hosts: ["danielwellington.com"] },
  { key: "guess", name: "Guess", hosts: ["guess.eu", "guess.com"] },
  { key: "tous", name: "Tous", hosts: ["tous.com"] },
  { key: "nomination", name: "Nomination Italy", hosts: ["nomination.com"] },
  { key: "pdpaola", name: "PDPAOLA", hosts: ["pdpaola.com"] },
  { key: "calvin-klein", name: "Calvin Klein", hosts: ["calvinklein.fr", "calvinklein.com"] },
  { key: "tommy-hilfiger", name: "Tommy Hilfiger", hosts: ["tommy.com"] },
  { key: "coeur-de-lion", name: "Coeur de Lion", hosts: ["coeurdelion.eu", "coeur.de"] },
  { key: "pilgrim", name: "Pilgrim", hosts: ["pilgrim.net"] },
  { key: "uno-de-50", name: "Uno de 50", hosts: ["unode50.com"] },
  { key: "morellato", name: "Morellato", hosts: ["morellato.com"] },
];

interface DealInput {
  storeKey: string;
  storeName: string;
  title: string;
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
}

function categoryOf(text: string): string {
  const t = text.toLowerCase();
  if (/oreille|boucle|créole|creole|dormeuse|earring|earcuff|piercing|puce|clou|hoop|stud/.test(t)) return "საყურე";
  if (/bague|ring/.test(t)) return "ბეჭედი";
  if (/bracelet|jonc|manchette|bangle|anklet|cheville|cuff/.test(t)) return "სამაჯური";
  if (/collier|sautoir|pendentif|chaîne|chaine|necklace|pendant|choker/.test(t)) return "ყელსაბამი";
  if (/charm/.test(t)) return "ჩარმი";
  return "სხვა";
}

function isJewellery(text: string): boolean {
  const t = text.toLowerCase();
  if (/montre|watch|stylo|pen\b|sac\b|bag\b|lunettes|sunglasses|foulard|ceinture|chapeau|décoration|decoration|figurine|parfum|porte-cl|keychain|trousse|pochette|bonnet|gants|portefeuille|wallet|chaussure|basket|sneaker|robe\b|pantalon|chemise|manteau|veste|casquette|écharpe|pull\b|hoodie|t-shirt/.test(t)) {
    return /bague|boucle|collier|bracelet|créole|creole|pendentif|sautoir|jonc/.test(t);
  }
  return true;
}

function hashOf(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const IMAGE_HOSTS = [
  "shopify.com",
  "myshopify.com",
  "shopifycdn.com",
  "demandware.net",
  "scene7.com",
  "akamaized.net",
  "cloudinary.com",
  "cloudfront.net",
  "fastly.net",
  "imgix.net",
  "azureedge.net",
  "b-cdn.net",
  "vtexassets.com",
  "ztat.net", // Zalando product photos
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
    const key = `deals/${store.key}-${hashOf(imageUrl)}.${ext}`;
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

interface MergeResult {
  added: number;
  updated: number;
  removed: number;
}

// Merges one store's refresh results into the stored deals instead of
// replacing them: new pieces are added, pieces already stored are updated
// in place when they come back (e.g. a price change), pieces confirmed
// still on sale get their last-checked time refreshed, and ONLY pieces the
// refresh explicitly confirmed as no longer on sale (expiredUrls) are
// deleted. A stored piece the refresh did not mention stays untouched —
// absence from a refresh never deletes anything.
async function mergeStoreDeals(
  ctx: Ctx,
  store: StoreDef,
  deals: DealInput[],
  expiredUrls: string[],
  stillOnSaleUrls: string[],
): Promise<MergeResult> {
  const db = ctx.db<typeof schema>();
  const old = await db.select().from(schema.deals).where(eq(schema.deals.storeKey, store.key));
  const oldByUrl = new Map(old.map((r) => [r.url, r]));
  const now = new Date();

  // Photos: a piece already stored keeps its stored photo unless the
  // refresh brought a new one that downloads successfully. A brand-new
  // piece is only added once its photo is stored, as before.
  for (const deal of deals) {
    const prev = oldByUrl.get(deal.url);
    if (prev?.imageBlobKey && (!deal.imageUrl || deal.imageUrl === prev.imageUrl)) {
      deal.imageUrl = prev.imageUrl;
      deal.imageBlobKey = prev.imageBlobKey;
    } else if (!(await ensurePhoto(ctx, store, deal)) && prev?.imageBlobKey) {
      deal.imageUrl = prev.imageUrl;
      deal.imageBlobKey = prev.imageBlobKey;
    }
    if (!prev) continue;
    // Keep a previously written Georgian description when the same product
    // comes back without a new one, so product pages never lose their text.
    if (!deal.descriptionKa) deal.descriptionKa = prev.descriptionKa;
    // Keep previously collected weight/dimensions/size when the same product
    // comes back with none of them, so its page never loses real specs.
    if (!deal.weight && !deal.dimensionsCm && !deal.size && (prev.weight || prev.dimensionsCm || prev.size)) {
      deal.weight = prev.weight;
      deal.dimensionsCm = prev.dimensionsCm;
      deal.size = prev.size;
      deal.specsCheckedAt = prev.specsCheckedAt;
    }
    if (!deal.detailsKa && prev.detailsKa) deal.detailsKa = prev.detailsKa;
  }
  const incoming = deals.filter((deal) => oldByUrl.has(deal.url) || deal.imageBlobKey);
  const incomingUrls = new Set(incoming.map((d) => d.url));

  // Deletion needs positive confirmation and loses to any report that the
  // piece is still on sale: a URL in deals or stillOnSaleUrls is kept.
  const stillUrls = new Set(stillOnSaleUrls.filter((url) => oldByUrl.has(url) && !incomingUrls.has(url)));
  const expired = [...new Set(expiredUrls)]
    .filter((url) => oldByUrl.has(url) && !incomingUrls.has(url) && !stillUrls.has(url))
    .map((url) => oldByUrl.get(url))
    .filter((row): row is DealRow => row != null);

  const statements: BatchItem<"sqlite">[] = [];
  let added = 0;
  let updated = 0;
  const newRows: (DealInput & { fetchedAt: Date })[] = [];
  for (const deal of incoming) {
    const prev = oldByUrl.get(deal.url);
    if (prev) {
      statements.push(
        db
          .update(schema.deals)
          .set({ ...deal, fetchedAt: now })
          .where(eq(schema.deals.id, prev.id)),
      );
      updated += 1;
    } else {
      newRows.push({ ...deal, fetchedAt: now });
      added += 1;
    }
  }
  if (newRows.length > 0) statements.push(db.insert(schema.deals).values(newRows));
  if (stillUrls.size > 0) {
    statements.push(
      db
        .update(schema.deals)
        .set({ fetchedAt: now })
        .where(inArray(schema.deals.id, [...stillUrls].map((url) => oldByUrl.get(url)?.id ?? -1))),
    );
  }
  if (expired.length > 0) {
    statements.push(db.delete(schema.deals).where(inArray(schema.deals.id, expired.map((r) => r.id))));
  }
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);

  // Delete photo blobs that no remaining piece uses (expired pieces and
  // photos replaced by a newer download).
  const expiredIds = new Set(expired.map((r) => r.id));
  const incomingByUrl = new Map(incoming.map((d) => [d.url, d]));
  const keep = new Set<string>();
  for (const row of old) {
    if (expiredIds.has(row.id)) continue;
    const blob = incomingByUrl.get(row.url)?.imageBlobKey ?? row.imageBlobKey;
    if (blob) keep.add(blob);
  }
  for (const deal of incoming) {
    if (deal.imageBlobKey) keep.add(deal.imageBlobKey);
  }
  for (const row of old) {
    if (row.imageBlobKey && !keep.has(row.imageBlobKey)) {
      await ctx.blobs.delete(row.imageBlobKey).catch(() => undefined);
    }
  }
  return { added, updated, removed: expired.length };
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
  "histoire-dor":
    'storeKey "histoire-dor" — Histoire d\'Or (famous French jewellery chain), soldes: https://www.histoiredor.com/fr_FR/soldes/ — silver/steel pieces are the ones that fall under 50 EUR; skip watches.',
  "marc-orian":
    'storeKey "marc-orian" — Marc Orian (famous French jewellery chain), start at https://www.marc-orian.com and find its soldes section; silver/steel pieces fall under 50 EUR.',
  maty: 'storeKey "maty" — Maty (famous French jeweller), outlet: https://www.maty.com/maty-outlet-bijoux-pas-cher-bijoux-discount.html and its soldes page; skip watches.',
  cleor:
    'storeKey "cleor" — Cleor (famous French jewellery chain, also sells partner brands like Morellato, Fossil, Michael Kors), soldes: https://www.cleor.com/soldes-T2263.htm — keep the partner brand name in the title when the piece is one; skip watches.',
  "julien-dorcel":
    'storeKey "julien-dorcel" — Julien d\'Orcel (famous French jewellery chain), soldes: https://www.juliendorcel.com/achat-soldes-bijoux-141 — keep the brand name in the title for partner-brand pieces; skip watches.',
  "les-nereides":
    'storeKey "les-nereides" — Les Néréides (famous French designer brand), soldes: https://www.lesnereides.com/collections/soldes — ONLY lesnereides.com is official; lookalike .shop sites are fake, never use them.',
  "les-georgettes":
    'storeKey "les-georgettes" — Les Georgettes (famous French brand), start at https://www.lesgeorgettes.com and find its soldes/offres section; skip watches and leather inserts sold alone.',
  "gas-bijoux":
    'storeKey "gas-bijoux" — Gas Bijoux (famous French brand), start at https://www.gasbijoux.com and find its soldes/promotions; jewellery only, no perfumes.',
  "lou-yetu":
    'storeKey "lou-yetu" — LÕU.YETU Paris (famous French brand), start at https://louyetu.fr and find its soldes/promotions (its sale events are often -30% sitewide with crossed-out prices).',
  "murat-paris":
    'storeKey "murat-paris" — Murat Paris (famous French silver brand), start at https://www.murat-paris.com and find its soldes/promotions section.',
  fossil:
    'storeKey "fossil" — Fossil France outlet jewellery: start at https://www.fossil.com/fr-fr and open Outlet > Femme > Bijoux (also check men\'s jewellery); jewellery only, no watches or bags.',
  coach:
    'storeKey "coach" — Coach jewellery discounts in France: Zalando promo selection https://www.zalando.fr/promo-montres-bijoux-femme/coach__taille-Taille---Unique/ (only COACH pieces; the "prix médian / prix de référence / prix habituel" shown is the old price) and the Coach France outlet https://fr.coach.com/fr_FR/shop/outlet — jewellery only (earrings, necklaces, bracelets, rings, charms), no bags, wallets, watches or clothing.',
  dkny: 'storeKey "dkny" — DKNY jewellery discounts in France are on Zalando: https://www.zalando.fr/promo-montres-bijoux-femme/dkny/ (only DKNY pieces; the "prix médian / prix de référence / prix habituel" shown is the old price) — jewellery only (earrings, necklaces, bracelets, rings), no watches, bags or clothing. DKNY\'s own site sells in USD and does not carry this jewellery in France, so do not use it.',
  "kate-spade":
    'storeKey "kate-spade" — Kate Spade jewellery discounts in France: Zalando https://www.zalando.fr/montres-bijoux-femme/kate-spade/ filtered to Promo pieces (only kate spade new york pieces; the "prix médian / prix de référence / prix habituel" shown is the old price) and the official EU store, start at https://www.katespade.eu/fr/shop/kate-spade-europe-stores and find its soldes jewellery — jewellery only (earrings, necklaces, bracelets, rings, charms), no bags, wallets, watches or clothing.',
  "michael-kors":
    'storeKey "michael-kors" — Michael Kors France, start at https://www.michaelkors.fr and find its Promotion/soldes section filtered to jewellery (bijoux); no bags, watches or clothing.',
  "daniel-wellington":
    'storeKey "daniel-wellington" — Daniel Wellington France offers: https://www.danielwellington.com/fr-fr/collections/offers — jewellery only (rings, bracelets, necklaces, earrings), no watches or bags. Note: only pieces with a real crossed-out old price count, ignore "€0" strikethroughs.',
  guess:
    'storeKey "guess" — Guess (French/EU store), start at https://www.guess.eu and find its soldes/promotions filtered to jewellery (bijoux); no bags, watches or clothing.',
  tous: 'storeKey "tous" — Tous France soldes jewellery: https://www.tous.com/fr-fr/soldes/bijoux/c/4145 — jewellery only, no bags or keyrings.',
  nomination:
    'storeKey "nomination" — Nomination Italy (French store), start at https://www.nomination.com/fr_fr and find pieces with a special/sale price (prix spécial) under 50 EUR, e.g. Composable charms.',
  pdpaola:
    'storeKey "pdpaola" — PDPAOLA (French store), start at https://www.pdpaola.com/fr and find its soldes / "Leaving Soon" last-pieces section.',
  "calvin-klein":
    'storeKey "calvin-klein" — Calvin Klein France jewellery, start at https://www.calvinklein.fr and find discounted jewellery ("Bonne Affaire" / soldes, shown with a reference price); jewellery only, no watches or clothing.',
  "tommy-hilfiger":
    'storeKey "tommy-hilfiger" — Tommy Hilfiger France soldes: https://fr.tommy.com/soldes — jewellery only (bracelets, necklaces, earrings, rings) if the French store lists any; no clothing, bags or watches. If it lists no jewellery, omit this store.',
  "coeur-de-lion":
    'storeKey "coeur-de-lion" — Coeur de Lion (famous German jewellery brand, EU store in French), start at https://coeurdelion.eu and find its outlet/sale collections.',
  pilgrim:
    'storeKey "pilgrim" — Pilgrim (famous Danish jewellery brand), start at https://pilgrim.net and find its sale section (prices in EUR, delivery to France).',
  "uno-de-50":
    'storeKey "uno-de-50" — Uno de 50 (famous Spanish jewellery brand), start at https://www.unode50.com/fr and find its soldes/promotions; most pieces are over 50 EUR, only take genuinely discounted ones under 50.',
  morellato:
    'storeKey "morellato" — Morellato (famous Italian jewellery brand), start at https://www.morellato.com and use its French/EU store soldes/promotions if it has one; if the official store has no sale section, omit this store (its discounted pieces also appear at Cleor).',
};

// Shared by the refresh agent and the backfill agent: bring over ALL data
// the store product page publishes, in Georgian, marking unpublished
// standard fields null instead of inventing values.
const DETAILS_RULES = `- detailsKa: a list of {label, value} entries in Georgian with ALL other data the product page publishes (do not repeat weight, dimensionsCm or size here — those are separate fields). Always include these standard fields, with value null when the page does not state them: "მასალა / მეტალი და მოოქროვება" (material/metal and plating, e.g. gold-plated brass, 925 silver, stainless steel), "ქვები / კრისტალები" (stones/crystals), "ფერი" (colour), "კოლექცია" (collection), "რეფერენსი (SKU)" (reference/SKU exactly as printed), "საკეტი / დამაგრება" (clasp/closure type), "წყალგამძლეობა" (water resistance), "გარანტია" (warranty), "მიწოდება საფრანგეთში" (delivery time and cost in France as stated on the page), "დაბრუნების პირობები" (returns terms as stated), "მოვლის ინსტრუქცია" (care instructions). Then add an entry for anything else the page states about the piece or the purchase (packaging, country of origin, certificates, adjustable/extension chain, hypoallergenic/nickel-free claims, engraving, gift options, payment in instalments, etc.) with a short Georgian label. Translate values into Georgian, keeping numbers, prices and references exact. Only state what the page actually says — never invent a material, stone, warranty, delivery term or any other value; a field the page does not publish stays null.`;

interface ExistingPiece {
  title: string;
  priceCents: number;
  url: string;
}

function agentMessage(storeKeys: string[], existingByStore: Map<string, ExistingPiece[]>): string {
  const lines = storeKeys.map((k, i) => `${i + 1}. ${STORE_LINES[k] ?? k}`).join("\n");
  const existingSections = storeKeys
    .filter((k) => (existingByStore.get(k) ?? []).length > 0)
    .map((k) => {
      const pieces = (existingByStore.get(k) ?? [])
        .map((p) => `  - ${p.title} — ${(p.priceCents / 100).toFixed(2)} EUR\n    ${p.url}`)
        .join("\n");
      return `Already on the site for storeKey "${k}" (re-check each of these):\n${pieces}`;
    })
    .join("\n\n");
  return `Collect current discounted jewellery deals under 50 EUR from these French online stores and save them by calling the saveAgentDeals action of this Space. This Space keeps every piece for as long as its sale lasts: your job is to ADD new discounted pieces and to re-check the pieces already on the site, reporting which of them are still on sale and which have ended. Work efficiently: outlet/soldes listing pages usually show title, prices, product links and photos, but open each chosen new piece's product page — its Georgian description and its weight, dimensions and size come from there.

Stores to check:
${lines}
${existingSections ? `\n${existingSections}\n` : ""}
Rules:
- Jewellery only: rings, earrings, necklaces, bracelets, charms, pendants. No watches, pens, decorations, bags or clothing.
- Only pieces currently discounted (a crossed-out old price, or clearly marked outlet/soldes price) AND priced under 50 EUR.
- NEW pieces: up to 8 per store that are NOT in the "Already on the site" list for that store, preferring the biggest discounts. Give each new piece the full data described below.
- RE-CHECK every "Already on the site" piece for the stores you check, and account for each one exactly once:
  - Still discounted, under 50 EUR and buyable, at the same price as listed: put its URL (exactly as listed above) in stillOnSaleUrls.
  - Still discounted and under 50 EUR but the price changed: include it in deals with its new priceEur/oldPriceEur and the exact URL listed above (title as on the site; descriptionKa, weight, dimensionsCm, size, detailsKa and imageUrl may be omitted — the stored ones are kept).
  - Sale ended — the discount is gone, the price is back to full or 50 EUR or more, the piece is sold out, or its product page no longer exists: put its URL in expiredUrls. Only do this on positive evidence from the piece's own product page (or a clear sold-out/full-price state there). A piece merely missing from an outlet listing page is NOT proof its sale ended — open its product page before deciding. Never guess a piece into expiredUrls: a wrongly expired piece is deleted from the site, while an unchecked piece simply stays and is re-checked on the next refresh.
  - If you genuinely cannot determine a piece's state (page blocked, site error), put it in neither list.
  Checking the outlet/soldes listing pages first is fine for spotting pieces still on sale at the same price; open the product page whenever the listing does not show the piece or its current price is unclear.
- For each NEW piece give: title exactly as on the site, priceEur (current price, number), oldPriceEur (crossed-out price, number, or null if the site shows none), url (the exact product page URL copied from the site), imageUrl (the direct product photo URL from the site — required: if the listing does not expose it, open the product page to get the photo; skip a piece rather than saving it without a photo; copy imageUrl byte-for-byte from the site — never change its host, path, file extension or query parameters, and never construct one from the product name), descriptionKa (a product description in Georgian, 2-4 sentences, for the piece's own page on this Space), and weight, dimensionsCm, size and detailsKa (see below — always include all of them, null when the store does not publish the value).
- For descriptionKa, write in Georgian only facts the site states: what the piece is, material/finish (e.g. gold-plated, silver, stainless steel), colour, stones or motifs, size/length/diameter, clasp or closure, and collection name if given. Translate the site's own description; never invent a material, stone, size or property the site does not state. If the page gives almost nothing, describe only what the title itself says.
- weight: the piece's weight exactly as the product page states it (poids), formatted in Georgian, e.g. "12 გ" (convert kg to grams). Many stores do not publish weight — then null. Never estimate weight from the photo, material or size.
- dimensionsCm: the piece's dimensions in centimetres as the product page states them, with Georgian labels, e.g. "სიგრძე 42 სმ", "დიამეტრი 1.2 სმ", "კულონი 2 × 1.5 სმ", "სამაჯური 17 სმ". Convert millimetres to centimetres (15 mm = 1.5 სმ). Include every dimension the page gives (length, width, height, diameter, pendant size, chain length). Null if the page gives no dimensions — never estimate from the photo.
- size: the size as the store labels it (taille), e.g. ring size "54", "M", or a wrist size the page calls a size. A plain length in cm belongs in dimensionsCm, not here. Null if the store gives no labelled size.
${DETAILS_RULES}
- Never invent a price, discount, URL or image. If a store has no new qualifying pieces after checking, still include it with an empty deals list plus its stillOnSaleUrls/expiredUrls from the re-check. If you could not check a store at all, omit it entirely — its pieces then stay on the site untouched.
- Call saveAgentDeals once with all stores you checked.`;
}

const dealOut = z.object({
  id: z.number(),
  // Stable per-product page id derived from the product URL, so a product
  // page link keeps working across refreshes.
  slug: z.string(),
  storeKey: z.string(),
  storeName: z.string(),
  title: z.string(),
  category: z.string(),
  priceCents: z.number(),
  oldPriceCents: z.number().nullable(),
  discountPct: z.number().nullable(),
  url: z.string(),
  imageUrl: z.string().nullable(),
  image: z.string().nullable(),
  descriptionKa: z.string().nullable(),
  // Weight / dimensions in cm / size as published by the store; null with
  // specsChecked=true means the store does not publish that value.
  weight: z.string().nullable(),
  dimensionsCm: z.string().nullable(),
  size: z.string().nullable(),
  specsChecked: z.boolean(),
  // All other store-published data in Georgian; null value = not published.
  details: z.array(z.object({ label: z.string(), value: z.string().nullable() })),
  fetchedAt: z.string(),
});

type DealRow = typeof schema.deals.$inferSelect;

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

async function dealToOut(ctx: Ctx, row: DealRow): Promise<z.infer<typeof dealOut>> {
  return {
    id: row.id,
    slug: hashOf(row.url),
    storeKey: row.storeKey,
    storeName: row.storeName,
    title: row.title,
    category: row.category,
    priceCents: row.priceCents,
    oldPriceCents: row.oldPriceCents,
    discountPct: row.discountPct,
    url: row.url,
    imageUrl: row.imageUrl,
    image: row.imageBlobKey ? await ctx.blobs.getUrl(row.imageBlobKey).catch(() => null) : null,
    descriptionKa: row.descriptionKa,
    weight: row.weight,
    dimensionsCm: row.dimensionsCm,
    size: row.size,
    specsChecked: row.specsCheckedAt != null,
    details: parseDetails(row.detailsKa),
    fetchedAt: row.fetchedAt.toISOString(),
  };
}

function fallbackDescriptionKa(row: DealRow): string {
  const price = `${(row.priceCents / 100).toLocaleString("ka-GE", { maximumFractionDigits: 2 })} €`;
  const discount =
    row.oldPriceCents && row.discountPct
      ? ` ფასი დაცემულია ${(row.oldPriceCents / 100).toLocaleString("ka-GE", { maximumFractionDigits: 2 })} €-დან ${price}-მდე (−${row.discountPct}%).`
      : ` ფასი ${price}-ია.`;
  return `ეს არის ${row.category} „${row.title}“ მაღაზიიდან ${row.storeName}.${discount} დეტალური მახასიათებლები და ხელმისაწვდომობა მაღაზიის გვერდზე გადაამოწმე.`;
}

async function generateDescriptionKa(ctx: Ctx, row: DealRow): Promise<string> {
  const result = await ctx.inference.complete(
    `დაწერე სამკაულის აღწერა ქართულად, 2-4 წინადადება, ონლაინ მაღაზიის პროდუქტის გვერდისთვის.

ცნობილი ფაქტები (მხოლოდ ესენი გამოიყენე):
- მაღაზია/ბრენდი: ${row.storeName}
- კატეგორია: ${row.category}
- პროდუქტის ორიგინალი სახელი: ${row.title}
- ფასი: ${(row.priceCents / 100).toFixed(2)} €${row.oldPriceCents ? `, ძველი ფასი ${(row.oldPriceCents / 100).toFixed(2)} €` : ""}

წესები: სახელი თარგმნე და ახსენი ქართულად (ფერი, მასალა, მოტივი მხოლოდ მაშინ, როცა სახელში წერია — მაგ. doré = ოქროსფერი/მოოქროვილი, argent = ვერცხლი, perle = მარგალიტი, cristal = კრისტალი). არ გამოიგონო მასალა, ქვა, ზომა, სიგრძე ან თვისება, რომელიც სახელში არ წერია. არ დაწერო მიწოდებაზე, გარანტიაზე ან საჩუქრის შეფუთვაზე.`,
    { schema: z.object({ descriptionKa: z.string().trim().min(20).max(1200) }) },
  );
  return result.descriptionKa;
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
  listDeals: defineAction({
    description: "Lists the stored discounted jewellery deals under 50 EUR grouped by store, with refresh status.",
    request: z.object({}),
    response: z.object({
      deals: z.array(dealOut),
      stores: z.array(z.object({ key: z.string(), name: z.string(), count: z.number() })),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.deals)
        .orderBy(asc(schema.deals.storeName), desc(schema.deals.discountPct), asc(schema.deals.priceCents));
      const deals = await Promise.all(rows.map((row) => dealToOut(ctx, row)));
      return {
        deals,
        stores: STORES.map((s) => ({
          key: s.key,
          name: s.name,
          count: rows.filter((r) => r.storeKey === s.key).length,
        })),
        status: await refreshStatus(ctx, AGENT_KEY),
      };
    },
  }),

  getDeal: defineAction({
    description:
      "Returns one discounted jewellery piece by its product-page slug, with its Georgian description (written and stored on first view when missing).",
    request: z.object({ slug: z.string().trim().min(1).max(64) }),
    response: z.object({ deal: dealOut.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.deals);
      const row = rows.find((r) => hashOf(r.url) === args.slug);
      if (!row) return { deal: null };
      if (!row.descriptionKa) {
        try {
          row.descriptionKa = await generateDescriptionKa(ctx, row);
          // Cache it for the next view; a viewer who cannot write still
          // gets the text in this response.
          await db
            .update(schema.deals)
            .set({ descriptionKa: row.descriptionKa })
            .where(eq(schema.deals.id, row.id))
            .catch(() => undefined);
        } catch {
          row.descriptionKa = fallbackDescriptionKa(row);
        }
      }
      return { deal: await dealToOut(ctx, row) };
    },
  }),

  completeProductPages: defineAction({
    description:
      "Completes every stored deal's product page: writes a Georgian description where missing, fetches the current store photo where missing, and collects weight, dimensions in cm and size from the store page where not yet checked.",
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
      const allRows = await db.select().from(schema.deals);
      const rows = allRows.filter((r) => !r.descriptionKa || !r.imageBlobKey);
      const specsRows = allRows.filter((r) => !r.specsCheckedAt || !r.detailsKa).slice(0, 40);
      let descriptionsFilled = 0;
      let photosFilled = 0;
      let remaining = 0;
      const photoless: DealRow[] = [];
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
            await db
              .update(schema.deals)
              .set({
                descriptionKa: row.descriptionKa,
                imageUrl: row.imageUrl,
                imageBlobKey: row.imageBlobKey,
              })
              .where(eq(schema.deals.id, row.id))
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
      "Saves store product photos for stored deals that are missing one, verifying and downloading each photo before storing it.",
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
      const rows = await db.select().from(schema.deals);
      let saved = 0;
      for (const photo of args.photos) {
        const row = rows.find((r) => r.url === photo.url && !r.imageBlobKey);
        const store = row ? STORES.find((st) => st.key === row.storeKey) : undefined;
        if (!row || !store) continue;
        const holder: PhotoHolder = { url: row.url, imageUrl: photo.imageUrl, imageBlobKey: null };
        if (await ensurePhoto(ctx, store, holder)) {
          await db
            .update(schema.deals)
            .set({ imageUrl: holder.imageUrl, imageBlobKey: holder.imageBlobKey })
            .where(eq(schema.deals.id, row.id));
          saved += 1;
        }
      }
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  saveSpecs: defineAction({
    description:
      "Saves weight, dimensions in cm, size and all other store-published product data (in Georgian) collected from store product pages for stored deals; a null value means the store does not publish it.",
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
      const rows = await db.select().from(schema.deals);
      let saved = 0;
      for (const entry of args.specs) {
        const row = rows.find((r) => r.url === entry.url);
        if (!row) continue;
        await db
          .update(schema.deals)
          .set({
            weight: entry.weight ?? null,
            dimensionsCm: entry.dimensionsCm ?? null,
            size: entry.size ?? null,
            detailsKa: detailsToJson(entry.detailsKa) ?? row.detailsKa,
            specsCheckedAt: new Date(),
          })
          .where(eq(schema.deals.id, row.id));
        saved += 1;
      }
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  refreshDeals: defineAction({
    description:
      "Starts a background check of all 34 famous jewellery stores and brands (Agatha, Swarovski, Pandora, Thomas Sabo, Histoire d'Or, Marc Orian, Maty, Cleor, Julien d'Orcel, Les Néréides, Les Georgettes, Gas Bijoux, LÕU.YETU, Fossil, Coach, DKNY, Kate Spade, Michael Kors, Daniel Wellington, Guess, Tous, Nomination, PDPAOLA, Calvin Klein and more) for discounted jewellery under 50 EUR; new pieces are added to the stored deals, stored pieces are re-checked, and only pieces whose sale has ended are removed.",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx) {
      assertCanRefresh(ctx);
      // The agent re-checks stored pieces so each one stays on the site
      // while its sale lasts and is removed only once the sale is over.
      // Longest-unchecked first, capped per store so the task stays bounded
      // as a store accumulates pieces.
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.deals).orderBy(asc(schema.deals.fetchedAt));
      const existingByStore = new Map<string, ExistingPiece[]>();
      for (const row of rows) {
        const list = existingByStore.get(row.storeKey) ?? [];
        if (list.length < RECHECK_PER_STORE) {
          list.push({ title: row.title, priceCents: row.priceCents, url: row.url });
          existingByStore.set(row.storeKey, list);
        }
      }
      // Stores are checked in parallel groups of four, so each agent task
      // stays bounded however many brands are on the list; each group's
      // save merges only its own stores.
      const keys = STORES.map((s) => s.key);
      const groups: string[][] = [];
      for (let i = 0; i < keys.length; i += 4) groups.push(keys.slice(i, i + 4));
      const [firstGroup = [], ...restGroups] = groups;
      const status = await startBackgroundRefresh(ctx, AGENT_KEY, {
        message: agentMessage(firstGroup, existingByStore),
        expectsAction: "saveAgentDeals",
        label: "მაღაზიების ფასდაკლებები",
        timeoutMs: 300_000,
      }).catch(() => refreshStatus(ctx, AGENT_KEY));
      await Promise.all(
        restGroups.map((group) =>
          ctx.agent
            .spawnTask(agentMessage(group, existingByStore), { expectsAction: "saveAgentDeals" })
            .catch(() => undefined),
        ),
      );
      ctx.invalidateQueries();
      return { status };
    },
  }),

  saveAgentDeals: defineAction({
    description:
      "Merges discounted jewellery deals under 50 EUR collected from the 34 famous stores/brands into the stored deals: new pieces are added, stored pieces keep their place while still on sale (stillOnSaleUrls refresh their last-checked time, a deal with a stored URL updates its price), and only pieces listed in expiredUrls — confirmed no longer on sale — are removed.",
    request: z.object({
      stores: z
        .array(
          z.object({
            storeKey: z.enum(STORES.map((s) => s.key) as [string, ...string[]]),
            // Stored pieces re-checked and confirmed still on sale / sale ended.
            stillOnSaleUrls: z.array(z.string().url().max(1000)).max(60).optional(),
            expiredUrls: z.array(z.string().url().max(1000)).max(60).optional(),
            deals: z
              .array(
                z.object({
                  title: z.string().trim().min(1).max(300),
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
              // Up to 8 new pieces plus stored pieces whose price changed.
              .max(24),
          }),
        )
        .max(8),
    }),
    response: z.object({
      status: refreshStatusSchema,
      saved: z.number(),
      added: z.number(),
      removed: z.number(),
    }),
    async handler(ctx, args) {
      assertCanRefresh(ctx);
      const cleaned: {
        store: StoreDef;
        deals: DealInput[];
        expiredUrls: string[];
        stillOnSaleUrls: string[];
      }[] = [];
      for (const entry of args.stores) {
        const store = STORES.find((s) => s.key === entry.storeKey);
        if (!store) continue;
        const seen = new Set<string>();
        const deals: DealInput[] = [];
        for (const d of entry.deals) {
          let host = "";
          try {
            host = new URL(d.url).hostname.toLowerCase();
          } catch {
            continue;
          }
          const allowed = store.hosts.some((h) => host === h || host.endsWith(`.${h}`));
          if (!allowed || seen.has(d.url)) continue;
          if (!isJewellery(d.title)) continue;
          seen.add(d.url);
          const old = d.oldPriceEur && d.oldPriceEur > d.priceEur ? d.oldPriceEur : null;
          deals.push({
            storeKey: store.key,
            storeName: store.name,
            title: d.title,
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
          });
        }
        cleaned.push({
          store,
          deals,
          expiredUrls: entry.expiredUrls ?? [],
          stillOnSaleUrls: entry.stillOnSaleUrls ?? [],
        });
      }
      let saved = 0;
      let added = 0;
      let removed = 0;
      const status = await finishBackgroundRefresh(ctx, AGENT_KEY, {
        data: cleaned,
        label: "მაღაზიების ფასდაკლებები",
        isEmpty: (data) => data.length === 0,
        save: async (data) => {
          for (const { store, deals, expiredUrls, stillOnSaleUrls } of data) {
            // Merge, never replace: new pieces join the stored ones, and
            // only pieces confirmed no longer on sale are removed. A new
            // piece whose photo cannot be fetched is skipped for now; the
            // stored pieces are unaffected either way.
            const result = await mergeStoreDeals(ctx, store, deals, expiredUrls, stillOnSaleUrls);
            saved += result.added + result.updated;
            added += result.added;
            removed += result.removed;
          }
        },
      });
      ctx.invalidateQueries();
      return { status, saved, added, removed };
    },
  }),
} satisfies ActionsModule;
