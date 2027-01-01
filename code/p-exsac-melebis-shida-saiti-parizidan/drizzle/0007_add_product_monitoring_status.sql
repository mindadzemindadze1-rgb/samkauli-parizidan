ALTER TABLE products ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
--> statement-breakpoint
ALTER TABLE products ADD COLUMN status_checked_at INTEGER;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN status_note TEXT NOT NULL DEFAULT '';
