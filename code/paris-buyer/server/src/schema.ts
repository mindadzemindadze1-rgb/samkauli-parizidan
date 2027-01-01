import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const ORDER_STATUSES = [
  "new",
  "quoted",
  "paid",
  "purchased",
  "shipped",
  "delivered",
  "cancelled",
] as const;

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerName: text("customer_name").notNull(),
  contact: text("contact").notNull(),
  category: text("category").notNull(),
  brand: text("brand").notNull().default(""),
  item: text("item").notNull(),
  link: text("link").notNull().default(""),
  sizeColor: text("size_color").notNull().default(""),
  budgetEur: real("budget_eur"),
  city: text("city").notNull().default(""),
  comment: text("comment").notNull().default(""),
  status: text("status", { enum: ORDER_STATUSES }).notNull().default("new"),
  quoteEur: real("quote_eur"),
  ownerNote: text("owner_note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  businessName: text("business_name").notNull().default("Paris Buyer"),
  tagline: text("tagline").notNull().default(""),
  commissionPct: real("commission_pct").notNull().default(15),
  minFeeEur: real("min_fee_eur").notNull().default(10),
  whatsapp: text("whatsapp").notNull().default(""),
  instagram: text("instagram").notNull().default(""),
  telegram: text("telegram").notNull().default(""),
  deliveryNote: text("delivery_note").notNull().default(""),
  paymentNote: text("payment_note").notNull().default(""),
});
