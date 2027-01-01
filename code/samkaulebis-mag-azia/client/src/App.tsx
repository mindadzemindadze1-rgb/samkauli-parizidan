import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import avatar1 from "./assets/avatar1.webp";
import avatar2 from "./assets/avatar2.webp";
import cover from "./assets/cover.webp";

const FIELDS = actionFields<typeof Actions>();

setFailureNoticeText(() => "რაღაც ვერ მოხერხდა — სცადე თავიდან.");

type Product = ApiResponse<typeof api, "listProducts">["products"][number];
type AdminData = ApiResponse<typeof api, "getAdmin">;
type View = { kind: "shop" } | { kind: "product"; slug: string } | { kind: "admin" };

function formatGel(priceGel: number | null): string {
  if (priceGel === null) return "ფასი მოთხოვნით";
  return `${priceGel.toLocaleString("ka-GE")} ₾`;
}

export function App() {
  const [view, setView] = useState<View>({ kind: "shop" });
  // Returning from a product lands back on the collection, not the cover.
  const [backToCollection, setBackToCollection] = useState(false);
  const shop = useQuery({ queryKey: ["products"], queryFn: () => api.listProducts({}) });

  useEffect(() => {
    if (view.kind === "shop" && backToCollection) {
      setBackToCollection(false);
      requestAnimationFrame(() => {
        document.getElementById("collection")?.scrollIntoView();
      });
      return;
    }
    window.scrollTo({ top: 0 });
  }, [view, backToCollection]);

  const isOwner = shop.data?.isOwner === true;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {view.kind === "shop" && (
        <Shop
          data={shop.data}
          isPending={shop.isPending}
          isError={shop.isError}
          isOwner={isOwner}
          onOpen={(slug) => setView({ kind: "product", slug })}
          onAdmin={() => setView({ kind: "admin" })}
        />
      )}
      {view.kind !== "shop" && (
        <>
          <SafeAreaTopScrim backgroundColor="var(--bg)" />
          <main className="mx-auto w-full max-w-5xl px-4 pb-16">
            {view.kind === "product" && (
              <ProductPage
                slug={view.slug}
                onBack={() => {
                  setBackToCollection(true);
                  setView({ kind: "shop" });
                }}
              />
            )}
            {view.kind === "admin" && isOwner && (
              <Admin onBack={() => setView({ kind: "shop" })} />
            )}
            {view.kind === "admin" && !isOwner && (
              <p className="py-16 text-center text-[var(--dim)]">ეს განყოფილება მხოლოდ მფლობელისთვისაა.</p>
            )}
          </main>
        </>
      )}
    </div>
  );
}

function Shop({
  data,
  isPending,
  isError,
  isOwner,
  onOpen,
  onAdmin,
}: {
  data: ApiResponse<typeof api, "listProducts"> | undefined;
  isPending: boolean;
  isError: boolean;
  isOwner: boolean;
  onOpen: (slug: string) => void;
  onAdmin: () => void;
}) {
  const [category, setCategory] = useState<string | null>(null);
  const products = (data?.products ?? []).filter(
    (p) => category === null || p.category === category,
  );

  const scrollToCollection = () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById("collection")
      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <>
      {/* Cover: the two brand faces together (shown to customers without
          names), with the headline written elegantly over the empty lilac
          space beside the models in the photo itself — no separate panel
          below. On phones the photo fills the top of the first screen and
          fades into lilac where the text sits. The collection is below. */}
      <section
        aria-label="ქავერი"
        className="relative isolate flex min-h-svh w-full flex-col overflow-hidden bg-[#e9dcf0]"
      >
        <img
          src={cover}
          alt="ბრენდის წარმომადგენლები პარიზში"
          className="absolute inset-x-0 top-0 h-[56svh] w-full object-cover object-[65%_center] md:inset-0 md:h-full md:object-[70%_center] lg:object-[35%_center] min-[1200px]:object-[0%_center]"
        />
        {/* Phone: photo melts into the lilac ground under the text,
            reaching solid lilac exactly where the photo ends. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[22svh] h-[34svh] bg-gradient-to-b from-transparent via-[#e9dcf0]/80 to-[#e9dcf0] md:hidden"
        />
        {/* Wider screens: soft lilac wash over the photo's empty side so
            the headline sits on the image and stays perfectly readable. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 hidden bg-gradient-to-r from-[#e6d5ee]/95 via-[#e6d5ee]/55 to-transparent md:block lg:via-[#e6d5ee]/40"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 hidden h-24 bg-gradient-to-t from-[var(--bg)]/80 to-transparent md:block"
        />
        {isOwner && (
          <div className="absolute inset-x-0 top-0 z-20 flex justify-end px-4 pt-safe">
            <button
              type="button"
              onClick={onAdmin}
              className="mt-4 shrink-0 rounded-full bg-white/85 px-4 py-2 text-sm font-medium text-[#211a12] backdrop-blur"
            >
              ადმინი
            </button>
          </div>
        )}
        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-end px-6 pt-[42svh] pb-14 text-center text-[#2b1a33] md:items-start md:justify-center md:px-12 md:py-20 md:text-left lg:px-20">
          <div aria-hidden="true" className="mb-6 flex items-center gap-3">
            <span className="h-px w-10 bg-[#b08d3e]" />
            <span className="h-1.5 w-1.5 rotate-45 bg-[#b08d3e]" />
            <span className="h-px w-10 bg-[#b08d3e] md:hidden" />
          </div>
          <h1 className="whitespace-nowrap font-serif text-[clamp(1.5rem,8vw,2.1rem)] font-semibold leading-[1.18] tracking-tight md:text-[2.6rem] md:leading-[1.12] lg:text-[2.9rem]">
            სამკაული პარიზიდან
          </h1>
          <p className="mt-3 font-serif text-xl font-medium italic leading-snug text-[#6e1423] md:text-2xl">
            იგრძენი პარიზის ელეგანტურობა
          </p>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#4a3757] md:text-base">
            საჩუქრად თუ საკუთარი თავისთვის — ისეთი ნივთები, საქართველოში სხვას
            რომ არ ექნება.
          </p>
          <button
            type="button"
            onClick={scrollToCollection}
            className="mt-8 rounded-full bg-[var(--bordeaux)] px-9 py-3.5 font-semibold tracking-wide text-[var(--on-bordeaux)] shadow-[0_12px_30px_-10px_rgba(110,20,35,0.65)]"
          >
            კოლექციის ნახვა ↓
          </button>
        </div>
      </section>

      <main id="collection" className="mx-auto w-full max-w-5xl scroll-mt-4 px-4 pb-16">
        <header className="pt-10 pb-2">
          <h2 className="font-serif text-3xl font-semibold leading-tight">კოლექცია</h2>
          <p className="mt-2 max-w-xl text-[var(--dim)]">
            თითოეული ნივთი შეკვეთით ჩამოდის პირდაპირ პარიზიდან: აირჩიე, დატოვე
            შეკვეთა და დაგიკავშირდებით.
          </p>
        </header>

      {data && data.categories.length > 1 && (
        <nav aria-label="კატეგორიები" className="flex flex-wrap gap-2 py-4">
          <CategoryChip
            label={`ყველა (${data.products.length})`}
            active={category === null}
            onClick={() => setCategory(null)}
          />
          {data.categories.map((c) => (
            <CategoryChip
              key={c.name}
              label={`${c.name} (${c.count})`}
              active={category === c.name}
              onClick={() => setCategory(c.name)}
            />
          ))}
        </nav>
      )}

      {isPending && <p className="py-16 text-center text-[var(--dim)]">იტვირთება…</p>}
      {isError && (
        <p className="py-16 text-center text-[var(--dim)]">
          კოლექცია ვერ ჩაიტვირთა — სცადე გვერდის განახლება.
        </p>
      )}
      {data && products.length === 0 && (
        <p className="py-16 text-center text-[var(--dim)]">
          {data.products.length === 0
            ? "კოლექცია მალე დაემატება."
            : "ამ კატეგორიაში ჯერ ნივთები არ არის."}
        </p>
      )}

        <section className="grid grid-cols-2 gap-x-4 gap-y-8 pt-2 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((p) => (
            <ProductCard key={p.slug} product={p} onOpen={() => onOpen(p.slug)} />
          ))}
        </section>
      </main>
    </>
  );
}

function CategoryChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-4 py-2 text-sm font-medium ${
        active
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : "border border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      {label}
    </button>
  );
}

function ProductCard({ product, onOpen }: { product: Product; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group text-left">
      <span className="block overflow-hidden rounded-[var(--radius)] bg-[var(--sand)]">
        {product.image ? (
          <img
            src={product.image}
            alt={product.titleKa}
            className="aspect-square w-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex aspect-square w-full items-center justify-center text-[var(--dim)]">
            ფოტო მალე
          </span>
        )}
      </span>
      <span className="mt-3 block text-sm leading-snug">{product.titleKa}</span>
      <span className="mt-1 block font-serif text-lg font-semibold text-[var(--bordeaux)]">
        {formatGel(product.priceGel)}
      </span>
    </button>
  );
}

function ProductPage({ slug, onBack }: { slug: string; onBack: () => void }) {
  const query = useQuery({
    queryKey: ["product", slug],
    queryFn: () => api.getProduct({ slug }),
  });
  const product = query.data?.product ?? null;

  return (
    <div className="pt-6">
      <button
        type="button"
        onClick={onBack}
        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
      >
        ← კოლექციაში დაბრუნება
      </button>

      {query.isPending && <p className="py-16 text-center text-[var(--dim)]">იტვირთება…</p>}
      {query.isError && (
        <p className="py-16 text-center text-[var(--dim)]">პროდუქტი ვერ ჩაიტვირთა.</p>
      )}
      {query.data && !product && (
        <p className="py-16 text-center text-[var(--dim)]">
          ეს ნივთი აღარ არის ხელმისაწვდომი — კოლექციაში სხვა სამკაულები ნახე.
        </p>
      )}

      {product && (
        <article className="mt-6 grid gap-8 md:grid-cols-2">
          <div className="overflow-hidden rounded-[var(--radius)] bg-[var(--sand)]">
            {product.image ? (
              <img
                src={product.image}
                alt={product.titleKa}
                className="aspect-square w-full object-cover"
              />
            ) : (
              <div className="flex aspect-square w-full items-center justify-center text-[var(--dim)]">
                ფოტო მალე
              </div>
            )}
          </div>
          <div>
            <p className="text-sm text-[var(--dim)]">{product.category}</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold leading-snug">
              {product.titleKa}
            </h2>
            <p className="mt-3 font-serif text-3xl font-semibold text-[var(--bordeaux)]">
              {formatGel(product.priceGel)}
            </p>
            {product.descriptionKa && (
              <p className="mt-4 leading-relaxed">{product.descriptionKa}</p>
            )}

            <section className="mt-6 flex items-center gap-4 rounded-[var(--radius)] bg-[var(--sand)] p-4">
              <img
                src={avatar1}
                alt="ბრენდის წარმომადგენელი"
                className="h-16 w-16 shrink-0 rounded-full object-cover object-top"
              />
              <p className="text-sm leading-relaxed">
                <span className="font-semibold">საჩუქრად?</span> გააოცე განსხვავებული
                ნივთით პირდაპირ პარიზიდან — სასაჩუქრე შეფუთვით ჩამოვა.{" "}
                <span className="font-semibold">საკუთარი თავისთვის?</span> ასეთი
                საქართველოში სხვას არ ექნება.
              </p>
            </section>

            <Specs product={product} />
            <OrderForm product={product} />
          </div>
        </article>
      )}
    </div>
  );
}

function Specs({ product }: { product: Product }) {
  const rows: { label: string; value: string | null }[] = [
    { label: "წონა", value: product.weight },
    { label: "ზომები", value: product.dimensionsCm },
    { label: "ზომა", value: product.size },
    ...product.details,
  ];
  if (!product.specsChecked && product.details.length === 0) return null;
  return (
    <section aria-label="მახასიათებლები" className="mt-6">
      <h3 className="font-serif text-lg font-semibold">მახასიათებლები</h3>
      <dl className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {rows.map((row) => (
          <div key={row.label} className="flex gap-4 py-2.5 text-sm">
            <dt className="w-40 shrink-0 text-[var(--dim)]">{row.label}</dt>
            <dd>{row.value ?? "მაღაზიას არ უწერია"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function OrderForm({ product }: { product: Product }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const submit = useMutation({
    mutationFn: () =>
      api.submitOrder({
        slug: product.slug,
        customerName: name.trim(),
        phone: phone.trim(),
        comment: comment.trim() ? comment.trim() : null,
      }),
    onSuccess: () => setDone(true),
    onError: (e) => setError(e instanceof Error ? e.message : "შეკვეთა ვერ გაიგზავნა."),
  });

  if (done) {
    return (
      <section className="mt-8 rounded-[var(--radius)] bg-[var(--sand)] p-5">
        <h3 className="font-serif text-lg font-semibold">შეკვეთა მიღებულია</h3>
        <p className="mt-2 text-sm leading-relaxed">
          მადლობა, {name.trim()}! „{product.titleKa}“ — {formatGel(product.priceGel)}.
          მალე დაგიკავშირდებით ნომერზე {phone.trim()} გადახდისა და მიწოდების დეტალებზე.
        </p>
      </section>
    );
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setError("ჩაწერე შენი სახელი.");
      return;
    }
    if (phone.trim().length < 5) {
      setError("ჩაწერე ტელეფონის ნომერი, რომელზეც დაგიკავშირდებით.");
      return;
    }
    setError("");
    submit.mutate();
  };

  return (
    <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <h3 className="font-serif text-lg font-semibold">შეკვეთა</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        ნივთი შეკვეთით ჩამოდის პარიზიდან — ჯერ შეკვეთა და გადახდა, შემდეგ მიწოდება.
      </p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="order-name" className="text-sm font-medium">
            სახელი
          </label>
          <input
            {...FIELDS.submitOrder.customerName}
            id="order-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
          />
        </div>
        <div>
          <label htmlFor="order-phone" className="text-sm font-medium">
            ტელეფონი
          </label>
          <input
            {...FIELDS.submitOrder.phone}
            id="order-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            placeholder="+995 …"
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
          />
        </div>
        <div>
          <label htmlFor="order-comment" className="text-sm font-medium">
            კომენტარი (სურვილისამებრ)
          </label>
          <textarea
            {...FIELDS.submitOrder.comment}
            id="order-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-[var(--bordeaux)]">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={submit.isPending}
          className="w-full rounded-full bg-[var(--bordeaux)] px-6 py-3 font-semibold text-[var(--on-bordeaux)] disabled:opacity-60"
        >
          {submit.isPending ? "იგზავნება…" : `შეკვეთა — ${formatGel(product.priceGel)}`}
        </button>
      </form>
    </section>
  );
}

function Admin({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const admin = useQuery({ queryKey: ["admin"], queryFn: () => api.getAdmin({}) });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    void queryClient.invalidateQueries({ queryKey: ["products"] });
  };
  const [notice, setNotice] = useState("");
  const [internalUrl, setInternalUrl] = useState<string | null>(null);
  const saveInternalUrl = useMutation({
    mutationFn: (url: string) => api.setInternalSiteUrl({ url }),
    onSuccess: () => setNotice("შიდა საიტის ბმული შეინახა."),
    onError: () => setNotice("ბმული ვერ შეინახა — შეამოწმე, https://-ით იწყებოდეს."),
    onSettled: invalidate,
  });

  const refresh = useMutation({
    mutationFn: () => api.refreshShop({}),
    onSuccess: () =>
      setNotice(
        "განახლება დაიწყო — ახალი აქციები დაემატება, ძველი ნივთები კი გადამოწმდება: სანამ აქციაშია, საიტზე დარჩება.",
      ),
    onError: () => setNotice("განახლება ვერ დაიწყო — სცადე თავიდან."),
    onSettled: invalidate,
  });
  const complete = useMutation({
    mutationFn: () => api.completeProductPages({}),
    onSuccess: (r) =>
      setNotice(
        `შეივსო: აღწერები ${r.descriptionsFilled}, ფოტოები ${r.photosFilled}; მახასიათებლები შესამოწმებელია ${r.specsToCheck} ნივთზე.`,
      ),
    onError: () => setNotice("შევსება ვერ მოხერხდა."),
    onSettled: invalidate,
  });

  const data = admin.data;

  return (
    <div className="pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          ← მაღაზიაში დაბრუნება
        </button>
        {data?.internalSiteUrl && (
        <a
          href={data.internalSiteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)]"
        >
          შიდა საიტი — ფასდაკლებები 50 €-მდე ↗
        </a>
        )}
      </div>

      <h2 className="mt-6 font-serif text-2xl font-semibold">
        კომპანიის სამართავი პულტი
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        შეკვეთები, პროდუქტები, ფასები, კურსი, AI მრჩეველი და ვიდეო-რეკლამები — ყველაფერი
        ერთ ადგილას.
      </p>

      {data && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveInternalUrl.mutate(internalUrl ?? data.internalSiteUrl ?? "");
          }}
        >
          <div className="min-w-56 flex-1">
            <label htmlFor="internal-site-url" className="text-sm font-medium">
              შიდა საიტის ბმული (მხოლოდ შენთვის)
            </label>
            <input
              {...FIELDS.setInternalSiteUrl.url}
              id="internal-site-url"
              value={internalUrl ?? data.internalSiteUrl ?? ""}
              onChange={(e) => setInternalUrl(e.target.value)}
              placeholder="https://…"
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
            />
          </div>
          <button
            type="submit"
            disabled={saveInternalUrl.isPending}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium disabled:opacity-60"
          >
            შენახვა
          </button>
        </form>
      )}

      {admin.isPending && <p className="py-10 text-[var(--dim)]">იტვირთება…</p>}
      {admin.isError && <p className="py-10 text-[var(--dim)]">ადმინის მონაცემები ვერ ჩაიტვირთა.</p>}

      {data && (
        <>
          <section
            aria-label="მიმოხილვა"
            className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            {[
              {
                label: "ახალი შეკვეთა",
                value: String(data.orders.filter((o) => o.status === "new").length),
              },
              { label: "სულ შეკვეთა", value: String(data.orders.length) },
              { label: "პროდუქტი მაღაზიაში", value: String(data.productCount) },
              {
                label: "ევრო/ლარი",
                value:
                  data.eurGelRate !== null
                    ? data.eurGelRate.toLocaleString("ka-GE", { maximumFractionDigits: 4 })
                    : "—",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <p className="font-serif text-2xl font-semibold">{stat.value}</p>
                <p className="mt-0.5 text-sm text-[var(--dim)]">{stat.label}</p>
              </div>
            ))}
          </section>

          <BrandReps data={data} onSaved={invalidate} />

          <section className="mt-5 grid gap-4 sm:grid-cols-2">
            <MarkupCard data={data} onSaved={invalidate} />
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
              <h3 className="font-serif text-lg font-semibold">კურსი და კოლექცია</h3>
              <p className="mt-2 text-sm leading-relaxed">
                ევრო/ლარი:{" "}
                {data.eurGelRate !== null
                  ? `${data.eurGelRate.toLocaleString("ka-GE", { maximumFractionDigits: 4 })} ₾${data.rateDate ? ` (${data.rateDate})` : ""}`
                  : "ჯერ არ ჩამოტვირთულა"}
                <br />
                სულ ნივთი: {data.productCount}
              </p>
              <ul className="mt-2 space-y-1 text-sm text-[var(--dim)]">
                {data.stores.map((s) => (
                  <li key={s.name}>
                    {s.name}: {s.count}
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => refresh.mutate()}
                  disabled={refresh.isPending}
                  className="rounded-full bg-[var(--bordeaux)] px-5 py-2.5 text-sm font-semibold text-[var(--on-bordeaux)] disabled:opacity-60"
                >
                  {refresh.isPending ? "მიმდინარეობს…" : "განახლება ახლა"}
                </button>
                <button
                  type="button"
                  onClick={() => complete.mutate()}
                  disabled={complete.isPending}
                  className="rounded-full border border-[var(--border)] px-5 py-2.5 text-sm font-medium disabled:opacity-60"
                >
                  {complete.isPending ? "ივსება…" : "გვერდების შევსება"}
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                განახლება მხოლოდ ამატებს ახალ აქციებს. ძველი ნივთი იშლება მხოლოდ
                მაშინ, როცა აქცია დასრულდა ან ნივთი გაიყიდა — სანამ აქციაშია,
                საიტზე რჩება.
              </p>
              {notice && (
                <p role="status" className="mt-3 text-sm text-[var(--dim)]">
                  {notice}
                </p>
              )}
            </div>
          </section>

          <OrdersSection data={data} onChanged={invalidate} />
          <AdminProducts onChanged={invalidate} />
        </>
      )}
    </div>
  );
}

function MarkupCard({ data, onSaved }: { data: AdminData; onSaved: () => void }) {
  const [value, setValue] = useState(String(data.markupPct));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: (markupPct: number) => api.setMarkup({ markupPct }),
    onSuccess: () => {
      setSaved(true);
      onSaved();
    },
    onError: () => setError("შენახვა ვერ მოხერხდა."),
  });

  const example =
    data.eurGelRate !== null
      ? Math.round(25 * (1 + (Number(value) || 0) / 100) * data.eurGelRate)
      : null;

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <h3 className="font-serif text-lg font-semibold">ფასის დანამატი</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        მაღაზიის ფასს ემატება ეს პროცენტი და ჯამი მიმდინარე კურსით ლარში გადაიყვანება.
      </p>
      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const n = Number(value);
          if (!Number.isFinite(n) || n < 0 || n > 1000) {
            setError("ჩაწერე პროცენტი 0-დან 1000-მდე.");
            return;
          }
          setError("");
          setSaved(false);
          save.mutate(n);
        }}
      >
        <div className="flex-1">
          <label htmlFor="markup" className="text-sm font-medium">
            დანამატი (%)
          </label>
          <input
            {...FIELDS.setMarkup.markupPct}
            id="markup"
            type="number"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
          />
        </div>
        <button
          type="submit"
          disabled={save.isPending}
          className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
        >
          {save.isPending ? "ინახება…" : "შენახვა"}
        </button>
      </form>
      {example !== null && (
        <p className="mt-3 text-sm text-[var(--dim)]">
          მაგალითი: 25 € → {example.toLocaleString("ka-GE")} ₾
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--bordeaux)]">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="mt-2 text-sm text-[var(--dim)]">
          შენახულია — ფასები მაღაზიაში განახლდა.
        </p>
      )}
    </div>
  );
}

function OrdersSection({ data, onChanged }: { data: AdminData; onChanged: () => void }) {
  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: "new" | "handled" }) => api.setOrderStatus(args),
    onSuccess: onChanged,
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteOrder({ id }),
    onSuccess: onChanged,
    onError: () => {},
  });
  const newCount = data.orders.filter((o) => o.status === "new").length;

  return (
    <section className="mt-8">
      <h3 className="font-serif text-xl font-semibold">
        შეკვეთები{newCount > 0 ? ` — ახალი: ${newCount}` : ""}
      </h3>
      {data.orders.length === 0 && (
        <p className="mt-3 text-[var(--dim)]">შეკვეთები ჯერ არ არის.</p>
      )}
      <ul className="mt-4 space-y-3">
        {data.orders.map((o) => (
          <li
            key={o.id}
            className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 ${
              o.status === "handled" ? "opacity-60" : ""
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">
                {o.customerName} ·{" "}
                <a href={`tel:${o.phone}`} className="text-[var(--bordeaux)] underline">
                  {o.phone}
                </a>
              </p>
              <p className="text-sm text-[var(--dim)]">
                {new Date(o.createdAt).toLocaleString("ka-GE")}
              </p>
            </div>
            <p className="mt-1 text-sm">
              {o.productTitleKa} —{" "}
              <span className="font-serif font-semibold">{formatGel(o.priceGel)}</span>
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              საყიდლად: {o.storeName}, {o.priceEur.toLocaleString("ka-GE")} € ·{" "}
              <a
                href={o.productUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                პროდუქტის გვერდი ↗
              </a>
            </p>
            {o.comment && <p className="mt-1 text-sm">„{o.comment}“</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setStatus.mutate({
                    id: o.id,
                    status: o.status === "new" ? "handled" : "new",
                  })
                }
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium"
              >
                {o.status === "new" ? "დამუშავებულად მონიშვნა" : "ახალად დაბრუნება"}
              </button>
              <button
                type="button"
                onClick={() => remove.mutate(o.id)}
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--bordeaux)]"
              >
                წაშლა
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type AdminProduct = ApiResponse<typeof api, "getAdminProducts">["products"][number];

function AdminProducts({ onChanged }: { onChanged: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-products"],
    queryFn: () => api.getAdminProducts({}),
  });
  const [notice, setNotice] = useState("");
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    onChanged();
  };
  const analyzeAll = useMutation({
    mutationFn: () => api.analyzeMissing({ limit: 5 }),
    onSuccess: (r) =>
      setNotice(
        r.remaining > 0
          ? `გააანალიზა ${r.analyzed} ნივთი; დარჩა ${r.remaining} — კიდევ დააჭირე.`
          : `გააანალიზა ${r.analyzed} ნივთი; ყველას აქვს ანალიზი.`,
      ),
    onError: () => setNotice("ანალიზი ვერ მოხერხდა — სცადე თავიდან."),
    onSettled: invalidate,
  });

  const products = query.data?.products ?? [];
  const missing = products.filter((p) => !p.analysis).length;

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-semibold">
          პროდუქტები და AI მრჩეველი ({products.length})
        </h3>
        {missing > 0 && (
          <button
            type="button"
            onClick={() => analyzeAll.mutate()}
            disabled={analyzeAll.isPending}
            className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
          >
            {analyzeAll.isPending ? "ანალიზდება…" : `AI ანალიზი ყველასთვის (დარჩა ${missing})`}
          </button>
        )}
      </div>
      {notice && (
        <p role="status" className="mt-2 text-sm text-[var(--dim)]">
          {notice}
        </p>
      )}
      {query.isPending && <p className="mt-3 text-[var(--dim)]">იტვირთება…</p>}
      {query.data && products.length === 0 && (
        <p className="mt-3 text-[var(--dim)]">
          პროდუქტები ჯერ არ არის — დააჭირე „განახლება ახლა“.
        </p>
      )}
      <ul className="mt-4 space-y-4">
        {products.map((p) => (
          <AdminProductCard key={p.slug} product={p} onChanged={invalidate} />
        ))}
      </ul>
    </section>
  );
}

function AdminProductCard({
  product: p,
  onChanged,
}: {
  product: AdminProduct;
  onChanged: () => void;
}) {
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const analyze = useMutation({
    mutationFn: () => api.analyzeProduct({ slug: p.slug }),
    onSuccess: onChanged,
    onError: () => setError("ანალიზი ვერ მოხერხდა — სცადე თავიდან."),
  });
  const setPrice = useMutation({
    mutationFn: (priceGel: number | null) => api.setProductPrice({ slug: p.slug, priceGel }),
    onSuccess: onChanged,
    onError: () => setError("ფასი ვერ შეიცვალა."),
  });
  const a = p.analysis;

  return (
    <li className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex gap-4">
        {p.image ? (
          <img
            src={p.image}
            alt={p.titleKa}
            className="h-24 w-24 shrink-0 rounded-lg object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-[var(--sand)] text-xs text-[var(--dim)]">
            ფოტო არ არის
          </div>
        )}
        <div className="min-w-0">
          <p className="font-semibold leading-snug">{p.titleKa}</p>
          <p className="mt-0.5 truncate text-sm text-[var(--dim)]">{p.title}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {p.storeName} · {p.priceEur.toLocaleString("ka-GE")} €
            {p.oldPriceEur !== null &&
              ` (ძველი ${p.oldPriceEur.toLocaleString("ka-GE")} €, −${p.discountPct ?? "?"}%)`}{" "}
            ·{" "}
            <a
              href={p.productUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              საყიდლად ↗
            </a>
          </p>
          <p className="mt-1 text-sm">
            მაღაზიაში ფასი:{" "}
            <span className="font-serif text-lg font-semibold text-[var(--bordeaux)]">
              {formatGel(p.priceGel)}
            </span>
            {p.priceGelOverride !== null && (
              <span className="text-[var(--dim)]">
                {" "}
                (შენი ფასი; ნაგულისხმევი {formatGel(p.defaultPriceGel)})
              </span>
            )}
          </p>
        </div>
      </div>

      {!a && (
        <button
          type="button"
          onClick={() => analyze.mutate()}
          disabled={analyze.isPending}
          className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
        >
          {analyze.isPending ? "ანალიზდება…" : "AI ანალიზი"}
        </button>
      )}

      {a && (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4 text-sm leading-relaxed">
          <div className="flex flex-wrap items-center gap-3">
            <p>
              AI შემოთავაზებული ფასი:{" "}
              <span className="font-serif text-xl font-semibold text-[var(--bordeaux)]">
                {formatGel(a.suggestedPriceGel)}
              </span>
              {a.profitGel !== null && (
                <span className="text-[var(--dim)]">
                  {" "}
                  — მოგება ≈ {a.profitGel.toLocaleString("ka-GE")} ₾
                  {a.costGel !== null && ` (თვითღირებულება ${a.costGel.toLocaleString("ka-GE")} ₾, მიწოდების გარეშე)`}
                </span>
              )}
            </p>
            {p.priceGelOverride !== a.suggestedPriceGel ? (
              <button
                type="button"
                onClick={() => setPrice.mutate(a.suggestedPriceGel)}
                disabled={setPrice.isPending}
                className="rounded-full bg-[var(--bordeaux)] px-4 py-2 text-sm font-semibold text-[var(--on-bordeaux)] disabled:opacity-60"
              >
                ამ ფასის დადება
              </button>
            ) : (
              <span className="font-medium text-[var(--accent)]">ეს ფასი დადებულია ✓</span>
            )}
            {p.priceGelOverride !== null && (
              <button
                type="button"
                onClick={() => setPrice.mutate(null)}
                disabled={setPrice.isPending}
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                ნაგულისხმევ ფასზე დაბრუნება
              </button>
            )}
          </div>
          <p>{a.priceReasonKa}</p>
          <p>
            <span className="font-semibold">უნიკალურობა: {a.uniquenessScore}/10.</span>{" "}
            {a.uniquenessKa}
          </p>
          <p>
            <span className="font-semibold">მომგებიანობა.</span> {a.profitabilityKa}
          </p>
          <div>
            <p className="font-semibold">მსგავსი პროდუქტები საქართველოში</p>
            <p className="mt-1">{a.competitorsNoteKa}</p>
            {a.competitors.length > 0 && (
              <ul className="mt-2 space-y-1">
                {a.competitors.map((c) => (
                  <li key={c.url}>
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      {c.name}
                    </a>
                    {c.priceGel !== null && (
                      <span className="text-[var(--dim)]">
                        {" "}
                        — {c.priceGel.toLocaleString("ka-GE")} ₾
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-lg bg-[var(--sand)] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">სარეკლამო ტექსტი</p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(a.adTextKa)
                    .then(() => setCopied(true))
                    .catch(() => setCopied(false));
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium"
              >
                {copied ? "დაკოპირდა ✓" : "კოპირება"}
              </button>
            </div>
            <p className="mt-2 whitespace-pre-wrap">{a.adTextKa}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--dim)]">
            <span>
              ანალიზი: {new Date(a.analyzedAt).toLocaleString("ka-GE")}
            </span>
            <button
              type="button"
              onClick={() => analyze.mutate()}
              disabled={analyze.isPending}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 font-medium disabled:opacity-60"
            >
              {analyze.isPending ? "ანალიზდება…" : "ანალიზის განახლება"}
            </button>
          </div>
        </div>
      )}
      <VideoAdBlock product={p} onChanged={onChanged} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--bordeaux)]">
          {error}
        </p>
      )}
    </li>
  );
}

function BrandReps({ data, onSaved }: { data: AdminData; onSaved: () => void }) {
  const products = useQuery({
    queryKey: ["admin-products"],
    queryFn: () => api.getAdminProducts({}),
  });
  const [form, setForm] = useState({
    avatar1Name: data.brand.avatar1Name,
    avatar1Role: data.brand.avatar1Role,
    avatar2Name: data.brand.avatar2Name,
    avatar2Role: data.brand.avatar2Role,
  });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.setBrand(form),
    onSuccess: () => {
      setSaved(true);
      onSaved();
    },
    onError: () => setError("შენახვა ვერ მოხერხდა."),
  });

  const presented = (n: number) =>
    (products.data?.products ?? []).filter((p) => p.videoAd?.presenter === n);
  const reps = [
    {
      n: 1,
      img: avatar1,
      nameKey: "avatar1Name" as const,
      roleKey: "avatar1Role" as const,
    },
    {
      n: 2,
      img: avatar2,
      nameKey: "avatar2Name" as const,
      roleKey: "avatar2Role" as const,
    },
  ];

  return (
    <section className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <h3 className="font-serif text-lg font-semibold">ბრენდის წარმომადგენლები</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        კომპანიის ორი მუდმივი სახე — მაღაზიაში, ვიდეო-რეკლამებში და სოციალურ ქსელებში.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {reps.map((rep) => {
          const list = presented(rep.n);
          return (
            <div key={rep.n} className="flex gap-4">
              <img
                src={rep.img}
                alt={form[rep.nameKey]}
                className="h-32 w-24 shrink-0 rounded-lg object-cover object-top"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <label htmlFor={`avatar${rep.n}-name`} className="text-sm font-medium">
                    სახელი
                  </label>
                  <input
                    {...FIELDS.setBrand[rep.nameKey]}
                    id={`avatar${rep.n}-name`}
                    value={form[rep.nameKey]}
                    onChange={(e) => setForm({ ...form, [rep.nameKey]: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor={`avatar${rep.n}-role`} className="text-sm font-medium">
                    როლი
                  </label>
                  <input
                    {...FIELDS.setBrand[rep.roleKey]}
                    id={`avatar${rep.n}-role`}
                    value={form[rep.roleKey]}
                    onChange={(e) => setForm({ ...form, [rep.roleKey]: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                  />
                </div>
                <p className="text-sm text-[var(--dim)]">
                  {list.length > 0
                    ? `წარმოადგენს ${list.length} პროდუქტის ვიდეოს: ${list.map((p) => p.titleKa).join(", ")}`
                    : "ვიდეოები ჯერ არ აქვს — პროდუქტზე „ვიდეო რეკლამა“ დააჭირე."}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setError("");
            setSaved(false);
            save.mutate();
          }}
          disabled={save.isPending}
          className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
        >
          {save.isPending ? "ინახება…" : "სახელების შენახვა"}
        </button>
        {saved && !error && (
          <span role="status" className="text-sm text-[var(--dim)]">
            შენახულია.
          </span>
        )}
        {error && (
          <span role="alert" className="text-sm text-[var(--bordeaux)]">
            {error}
          </span>
        )}
      </div>
    </section>
  );
}

function VideoAdBlock({
  product: p,
  onChanged,
}: {
  product: AdminProduct;
  onChanged: () => void;
}) {
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const generate = useMutation({
    mutationFn: () => api.generateVideoAd({ slug: p.slug }),
    onSuccess: onChanged,
    onError: () => setError("ვიდეო-პაკეტი ვერ შეიქმნა — სცადე თავიდან."),
  });
  const v = p.videoAd;
  const copy = (label: string, text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setCopied(label))
      .catch(() => setCopied(""));
  };

  return (
    <div className="mt-4 border-t border-[var(--border)] pt-4 text-sm leading-relaxed">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="font-serif text-base font-semibold">ვიდეო რეკლამა</h4>
        {p.videoPriority && (
          <span className="rounded-full bg-[var(--bordeaux)] px-3 py-1 text-xs font-semibold text-[var(--on-bordeaux)]">
            პირველი ხუთეული — ვიდეო ჯერ ამას
          </span>
        )}
        <button
          type="button"
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
        >
          {generate.isPending
            ? "იქმნება…"
            : v
              ? "ვიდეო-პაკეტის განახლება"
              : "ვიდეო-პაკეტის შექმნა"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[var(--bordeaux)]">
          {error}
        </p>
      )}
      {v && (
        <div className="mt-3 space-y-3">
          <p className="flex items-center gap-3">
            <img
              src={v.presenter === 1 ? avatar1 : avatar2}
              alt="წარმომადგენელი"
              className="h-12 w-12 rounded-full object-cover object-top"
            />
            <span>
              წარმოადგენს ბრენდის {v.presenter === 1 ? "პირველი" : "მეორე"} სახე ·
              ვერტიკალური ვიდეო TikTok / Instagram / Facebook Reels-ისთვის
            </span>
          </p>
          {(
            [
              ["სცენარი", v.scriptKa],
              ["გახმოვანების ტექსტი", v.voiceoverKa],
              ["ტექსტი ეკრანზე", v.onScreenTextKa],
              ["აღწერა და ჰეშთეგები", v.captionKa],
            ] as [string, string][]
          ).map(([label, text]) => (
            <div key={label} className="rounded-lg bg-[var(--sand)] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{label}</p>
                <button
                  type="button"
                  onClick={() => copy(label, text)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium"
                >
                  {copied === label ? "დაკოპირდა ✓" : "კოპირება"}
                </button>
              </div>
              <p className="mt-2 whitespace-pre-wrap">{text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
