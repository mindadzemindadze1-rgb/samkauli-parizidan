ALTER TABLE products ADD COLUMN model_no INTEGER;
--> statement-breakpoint
UPDATE products SET model_no = (SELECT COUNT(*) FROM products AS p2 WHERE p2.id <= products.id);
--> statement-breakpoint
CREATE UNIQUE INDEX products_model_no_unique ON products (model_no);
