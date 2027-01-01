import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const DEFAULT_SETTINGS = {
  id: 1,
  businessName: "Paris Buyer",
  tagline:
    "ფრანგული და ევროპული ბრენდები პარიზიდან — შეკვეთით, საქართველოში მიწოდებით",
  commissionPct: 15,
  minFeeEur: 10,
  whatsapp: "",
  instagram: "",
  telegram: "",
  deliveryNote:
    "მიწოდების ვადა დამოკიდებულია მაღაზიაზე და ტრანსპორტზე — ზუსტ ვადას შეკვეთის დადასტურებისას შეგატყობინებთ.",
  paymentNote:
    "ჯერ ვამოწმებთ ხელმისაწვდომობას და გიგზავნით საბოლოო ფასს. გადახდის შემდეგ ვყიდულობთ ნივთს პარიზში.",
};

const settingsShape = z.object({
  businessName: z.string(),
  tagline: z.string(),
  commissionPct: z.number(),
  minFeeEur: z.number(),
  whatsapp: z.string(),
  instagram: z.string(),
  telegram: z.string(),
  deliveryNote: z.string(),
  paymentNote: z.string(),
});

const orderShape = z.object({
  id: z.number(),
  customerName: z.string(),
  contact: z.string(),
  category: z.string(),
  brand: z.string(),
  item: z.string(),
  link: z.string(),
  sizeColor: z.string(),
  budgetEur: z.number().nullable(),
  city: z.string(),
  comment: z.string(),
  status: z.enum(schema.ORDER_STATUSES),
  quoteEur: z.number().nullable(),
  ownerNote: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

async function loadSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const existing = rows[0];
  if (existing) return existing;
  const [inserted] = await db.insert(schema.settings).values(DEFAULT_SETTINGS).returning();
  return inserted ?? DEFAULT_SETTINGS;
}

function requireOwner(ctx: Ctx) {
  if (!ctx.viewer?.isOwner) {
    throw new Error("ეს ნაწილი მხოლოდ მფლობელისთვისაა.");
  }
}

function toOrder(row: typeof schema.orders.$inferSelect) {
  return {
    id: row.id,
    customerName: row.customerName,
    contact: row.contact,
    category: row.category,
    brand: row.brand,
    item: row.item,
    link: row.link,
    sizeColor: row.sizeColor,
    budgetEur: row.budgetEur,
    city: row.city,
    comment: row.comment,
    status: row.status,
    quoteEur: row.quoteEur,
    ownerNote: row.ownerNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const Actions = {
  getSite: defineAction({
    description:
      "Returns the public shop settings (name, commission, contacts, notes) and whether the viewer is the owner.",
    request: z.object({}),
    response: z.object({ settings: settingsShape, isOwner: z.boolean() }),
    async handler(ctx) {
      const s = await loadSettings(ctx);
      return {
        settings: {
          businessName: s.businessName,
          tagline: s.tagline,
          commissionPct: s.commissionPct,
          minFeeEur: s.minFeeEur,
          whatsapp: s.whatsapp,
          instagram: s.instagram,
          telegram: s.telegram,
          deliveryNote: s.deliveryNote,
          paymentNote: s.paymentNote,
        },
        isOwner: ctx.viewer?.isOwner === true,
      };
    },
  }),

  submitOrder: defineAction({
    description:
      "Submits a customer pre-order request (item wanted from Paris, contact, budget) for the owner to quote.",
    request: z.object({
      customerName: z.string().trim().min(1, "მიუთითე სახელი").max(120),
      contact: z.string().trim().min(3, "მიუთითე ტელეფონი ან სოციალური ქსელი").max(160),
      category: z.string().trim().min(1).max(60),
      brand: z.string().trim().max(120).default(""),
      item: z.string().trim().min(1, "აღწერე, რა ნივთი გინდა").max(500),
      link: z.string().trim().max(1000).default(""),
      sizeColor: z.string().trim().max(200).default(""),
      budgetEur: z.number().positive().max(1000000).nullable().default(null),
      city: z.string().trim().max(120).default(""),
      comment: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.orders)
        .values({ ...args, status: "new" as const })
        .returning();
      if (!inserted) throw new Error("შეკვეთა ვერ გაიგზავნა, სცადე თავიდან.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  listOrders: defineAction({
    description: "Owner only: lists all customer order requests, newest first.",
    request: z.object({}),
    response: z.object({ orders: z.array(orderShape) }),
    async handler(ctx) {
      requireOwner(ctx);
      const rows = await ctx
        .db<typeof schema>()
        .select()
        .from(schema.orders)
        .orderBy(desc(schema.orders.id));
      return { orders: rows.map(toOrder) };
    },
  }),

  updateOrder: defineAction({
    description:
      "Owner only: updates an order's status, quoted final price in EUR, and private owner note.",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(schema.ORDER_STATUSES),
      quoteEur: z.number().nonnegative().max(1000000).nullable(),
      ownerNote: z.string().trim().max(1000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ctx
        .db<typeof schema>()
        .update(schema.orders)
        .set({
          status: args.status,
          quoteEur: args.quoteEur,
          ownerNote: args.ownerNote,
          updatedAt: new Date(),
        })
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteOrder: defineAction({
    description: "Owner only: deletes an order request.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ctx
        .db<typeof schema>()
        .delete(schema.orders)
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateSettings: defineAction({
    description:
      "Owner only: updates shop settings — business name, commission percent, minimum fee, contact channels and customer-facing notes.",
    request: z.object({
      businessName: z.string().trim().min(1, "მიუთითე ბიზნესის სახელი").max(80),
      tagline: z.string().trim().max(240),
      commissionPct: z.number().min(0).max(100),
      minFeeEur: z.number().min(0).max(10000),
      whatsapp: z.string().trim().max(60),
      instagram: z.string().trim().max(200),
      telegram: z.string().trim().max(200),
      deliveryNote: z.string().trim().max(600),
      paymentNote: z.string().trim().max(600),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await loadSettings(ctx);
      await ctx
        .db<typeof schema>()
        .update(schema.settings)
        .set(args)
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
