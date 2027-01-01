import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const stores = sqliteTable("stores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  type: text("type").notNull(),
  brands: text("brands").notNull(),
  address: text("address").notNull(),
  website: text("website").notNull().default(""),
  notes: text("notes").notNull().default(""),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
  checkNote: text("check_note").notNull().default(""),
  productCount: integer("product_count").notNull().default(0),
  // Total women's shoe models the agent saw on the store's listings, so
  // depth (collected vs on-site) is visible and shallow stores re-queue.
  siteTotal: integer("site_total"),
  // Set when a refresh batch claims the store, so frequent parallel runs
  // do not send two agents to the same store at once.
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
});

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Permanent sequential model number shown on the card (#1, #2, ...).
  // Assigned once in arrival order, never changed and never reused, so
  // Natia can name a model by number for a video/photo/poster.
  modelNo: integer("model_no").unique(),
  url: text("url").notNull().unique(),
  name: text("name").notNull(),
  brand: text("brand").notNull(),
  store: text("store").notNull(),
  category: text("category").notNull(),
  priceEur: real("price_eur").notNull(),
  oldPriceEur: real("old_price_eur"),
  discountPct: integer("discount_pct"),
  imageBlobKey: text("image_blob_key"),
  imageUrl: text("image_url").notNull().default(""),
  color: text("color").notNull().default(""),
  sizes: text("sizes").notNull().default(""),
  // Heel height in cm when the store states it (name/spec/agent); null
  // when unknown — never guessed. Powers "sort by length" (heel height).
  heelCm: real("heel_cm"),
  // Dominant colours measured from the actual photo pixels (JSON shares,
  // e.g. {"black":0.65,"grey":0.16}), so a model whose stated colour
  // disagrees with its photo (black shoe filed as "Rouge") sorts by what
  // it looks like. "" = not analysed yet, "{}" = analysis failed.
  photoColorShares: text("photo_color_shares").notNull().default(""),
  photoColorAt: integer("photo_color_at", { mode: "timestamp_ms" }),
  // Permanent per-model monitoring: the store page is re-checked on a
  // schedule for price/discount/availability. "gone" = removed or sold
  // out on the store site (hidden from the catalog, number kept);
  // "unknown" = page could not be read (blocked), kept visible.
  status: text("status").notNull().default("active"),
  statusCheckedAt: integer("status_checked_at", { mode: "timestamp_ms" }),
  statusNote: text("status_note").notNull().default(""),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const catalogMeta = sqliteTable("catalog_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
