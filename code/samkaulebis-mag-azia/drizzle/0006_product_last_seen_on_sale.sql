ALTER TABLE products ADD COLUMN last_seen_on_sale_at INTEGER;
--> statement-breakpoint
UPDATE products SET last_seen_on_sale_at = fetched_at WHERE last_seen_on_sale_at IS NULL;
