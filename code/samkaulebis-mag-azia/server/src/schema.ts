import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One jewellery piece collected from a French store's discounted range.
// Store name, product URL and EUR prices are INTERNAL (owner sourcing data):
// customer-facing actions never return them. Customers see titleKa,
// descriptionKa, specs and the GEL price computed from priceCents, the
// markup and the EUR/GEL rate in `settings`.
export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  storeKey: text("store_key").notNull(),
  storeName: text("store_name").notNull(),
  title: text("title").notNull(),
  // Georgian product name shown to customers, without brand or store name.
  titleKa: text("title_ka"),
  category: text("category").notNull(),
  priceCents: integer("price_cents").notNull(),
  oldPriceCents: integer("old_price_cents"),
  discountPct: integer("discount_pct"),
  url: text("url").notNull(),
  imageUrl: text("image_url"),
  imageBlobKey: text("image_blob_key"),
  descriptionKa: text("description_ka"),
  // Weight / dimensions in cm / size exactly as the store publishes them
  // (Georgian-formatted text); null means the store does not publish it,
  // once specsCheckedAt is set. Null specsCheckedAt = not checked yet.
  weight: text("weight"),
  dimensionsCm: text("dimensions_cm"),
  size: text("size"),
  specsCheckedAt: integer("specs_checked_at", { mode: "timestamp_ms" }),
  // JSON array of {label, value|null} in Georgian: every other datum the
  // store page publishes. Rows that would reveal sourcing (delivery in
  // France, returns, SKU, collection) are filtered out of customer output.
  detailsKa: text("details_ka"),
  // Owner-accepted selling price in whole GEL overriding the default
  // markup calculation for this piece only; null = default price.
  priceGelOverride: integer("price_gel_override"),
  // Cached AI advisor analysis (JSON, Georgian): suggested price,
  // competitors in Georgia, uniqueness, profitability, ad text.
  // Admin-only; never returned to customers.
  aiAnalysisKa: text("ai_analysis_ka"),
  aiAnalyzedAt: integer("ai_analyzed_at", { mode: "timestamp_ms" }),
  // Cached video-ad package (JSON, Georgian): script, voiceover text,
  // on-screen price text, caption/hashtags, presenter avatar. Admin-only.
  videoAdKa: text("video_ad_ka"),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
  // Last time a refresh confirmed this piece is still on sale (discounted,
  // under 50 EUR, available). Owner's rule: a piece stays on the shop as
  // long as it is on sale; refresh only adds new pieces and removes a
  // stored one when a re-check finds it outdated (sale ended, sold out,
  // page gone) — or, as a backstop, when it has not been confirmed on
  // sale for a long time despite daily re-checks.
  lastSeenOnSaleAt: integer("last_seen_on_sale_at", { mode: "timestamp_ms" }),
});

// Singleton shop settings (id = 1): owner-editable markup and the last
// EUR/GEL rate fetched from the National Bank of Georgia.
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  markupPct: real("markup_pct").notNull().default(100),
  eurGelRate: real("eur_gel_rate"),
  rateDate: text("rate_date"),
  rateFetchedAt: integer("rate_fetched_at", { mode: "timestamp_ms" }),
  // The two brand-face avatars: owner-editable names and roles.
  avatar1Name: text("avatar1_name"),
  avatar1Role: text("avatar1_role"),
  avatar2Name: text("avatar2_name"),
  avatar2Role: text("avatar2_role"),
  // Owner's internal discounts site link, pasted by the owner in admin
  // and stored here — never hard-coded in source, never sent to customers.
  internalSiteUrl: text("internal_site_url"),
});

// Customer order requests (pre-order: customer orders and pays first,
// then the owner buys the piece). Price snapshot in GEL at order time;
// internal sourcing fields kept for the owner only.
export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  comment: text("comment"),
  productSlug: text("product_slug").notNull(),
  productTitleKa: text("product_title_ka").notNull(),
  priceGel: integer("price_gel").notNull(),
  // Internal: where the owner buys it and at what EUR price.
  storeName: text("store_name").notNull(),
  productUrl: text("product_url").notNull(),
  priceEurCents: integer("price_eur_cents").notNull(),
  status: text("status", { enum: ["new", "handled"] }).notNull().default("new"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
