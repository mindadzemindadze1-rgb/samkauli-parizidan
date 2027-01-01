DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  contact TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  size_color TEXT NOT NULL DEFAULT '',
  budget_eur REAL,
  city TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  quote_eur REAL,
  owner_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'Paris Buyer',
  tagline TEXT NOT NULL DEFAULT 'ფრანგული და ევროპული ბრენდები პარიზიდან — შეკვეთით, საქართველოში მიწოდებით',
  commission_pct REAL NOT NULL DEFAULT 15,
  min_fee_eur REAL NOT NULL DEFAULT 10,
  whatsapp TEXT NOT NULL DEFAULT '',
  instagram TEXT NOT NULL DEFAULT '',
  telegram TEXT NOT NULL DEFAULT '',
  delivery_note TEXT NOT NULL DEFAULT 'მიწოდების ვადა დამოკიდებულია მაღაზიაზე და ტრანსპორტზე — ზუსტ ვადას შეკვეთის დადასტურებისას შეგატყობინებთ.',
  payment_note TEXT NOT NULL DEFAULT 'ჯერ ვამოწმებთ ხელმისაწვდომობას და გიგზავნით საბოლოო ფასს. გადახდის შემდეგ ვყიდულობთ ნივთს პარიზში.'
);
