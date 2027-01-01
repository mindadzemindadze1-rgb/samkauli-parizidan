import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const deals = sqliteTable("deals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  storeKey: text("store_key").notNull(),
  storeName: text("store_name").notNull(),
  title: text("title").notNull(),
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
  // store page publishes (material, stones, colour, collection, reference,
  // clasp, water resistance, warranty, delivery, returns, care, ...).
  // A null value marks a standard field the store does not publish.
  detailsKa: text("details_ka"),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});
