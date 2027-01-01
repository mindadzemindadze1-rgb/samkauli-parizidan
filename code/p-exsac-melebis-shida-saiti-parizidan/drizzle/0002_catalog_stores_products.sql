DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  brands TEXT NOT NULL,
  address TEXT NOT NULL,
  website TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  checked_at INTEGER,
  check_note TEXT NOT NULL DEFAULT '',
  product_count INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  store TEXT NOT NULL,
  category TEXT NOT NULL,
  price_eur REAL NOT NULL,
  old_price_eur REAL,
  discount_pct INTEGER,
  image_blob_key TEXT,
  image_url TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  sizes TEXT NOT NULL DEFAULT '',
  checked_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX products_category_idx ON products(category);
--> statement-breakpoint
CREATE INDEX products_store_idx ON products(store);
--> statement-breakpoint
CREATE TABLE catalog_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
