DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_key TEXT NOT NULL,
  store_name TEXT NOT NULL,
  title TEXT NOT NULL,
  title_ka TEXT,
  category TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  old_price_cents INTEGER,
  discount_pct INTEGER,
  url TEXT NOT NULL,
  image_url TEXT,
  image_blob_key TEXT,
  description_ka TEXT,
  weight TEXT,
  dimensions_cm TEXT,
  size TEXT,
  specs_checked_at INTEGER,
  details_ka TEXT,
  fetched_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  markup_pct REAL NOT NULL DEFAULT 100,
  eur_gel_rate REAL,
  rate_date TEXT,
  rate_fetched_at INTEGER
);
--> statement-breakpoint
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  comment TEXT,
  product_slug TEXT NOT NULL,
  product_title_ka TEXT NOT NULL,
  price_gel INTEGER NOT NULL,
  store_name TEXT NOT NULL,
  product_url TEXT NOT NULL,
  price_eur_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL
);
