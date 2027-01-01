DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_key TEXT NOT NULL,
  store_name TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  old_price_cents INTEGER,
  discount_pct INTEGER,
  url TEXT NOT NULL,
  image_url TEXT,
  image_blob_key TEXT,
  fetched_at INTEGER NOT NULL
);
