import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, useSpaceViewer } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";

type Deal = ApiResponse<typeof api, "listDeals">["deals"][number];

const CATEGORIES = ["ყველა", "ყელსაბამი", "საყურე", "ბეჭედი", "სამაჯური", "ჩარმი", "სხვა"];
type SortKey = "discount" | "priceAsc" | "priceDesc";

function eur(cents: number): string {
  return `${(cents / 100).toLocaleString("ka-GE", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })} €`;
}

function fmtTime(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleString("ka-GE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Owner-only entrance to the customer-facing shop Space
// (samkaulebis-mag-azia). This internal discounts page is the admin side;
// the relative sibling route resolves to the shop Space on the same host.
// Hidden for everyone else, including public share-link viewers, for whom
// useSpaceViewer() returns null.
function ShopAdminLink({ variant }: { variant: "hero" | "inline" }) {
  const viewer = useSpaceViewer();
  if (!viewer?.you.owner) return null;
  return (
    <a
      href="../samkaulebis-mag-azia/"
      aria-label="მომხმარებლის მაღაზია / admin — გადასვლა მომხმარებლის მაღაზიაში"
      className={
        variant === "hero"
          ? "inline-flex items-center whitespace-nowrap rounded-full border border-[#ffd98a] px-4 py-2.5 text-sm font-bold text-[#ffd98a] sm:px-5 sm:text-base"
          : "inline-flex items-center whitespace-nowrap rounded-full border border-[var(--accent)] px-3.5 py-1.5 text-sm font-semibold text-[var(--accent)]"
      }
    >
      მომხმარებლის მაღაზია / admin ↗
    </a>
  );
}

function DealCard({ deal }: { deal: Deal }) {
  return (
    <a
      href={`#/product/${deal.slug}`}
      aria-label={`${deal.title} — ${deal.storeName}, ${eur(deal.priceCents)}`}
      className="group flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="relative aspect-square bg-white">
        {deal.image ? (
          <img src={deal.image} alt={deal.title} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-4 text-center text-sm text-[var(--dim)]">
            ფოტო ვერ ჩაიტვირთა
          </div>
        )}
        <DiscountBadge deal={deal} />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--gold)]">
          {deal.storeName} · {deal.category}
        </p>
        <p className="line-clamp-2 min-h-10 text-sm font-medium leading-5 text-[var(--text)]">{deal.title}</p>
        <p className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-1">
          <span className="text-xl font-bold text-[var(--text)]">{eur(deal.priceCents)}</span>
          {deal.oldPriceCents ? (
            <span className="text-sm text-[var(--dim)] line-through">{eur(deal.oldPriceCents)}</span>
          ) : null}
        </p>
        <p className="text-sm font-semibold text-[var(--accent)]">პროდუქტის გვერდი →</p>
      </div>
    </a>
  );
}

// Each product has its own page at #/product/<slug>; the slug comes from the
// product URL, so the link survives the daily refresh replacing the rows.
function slugFromHash(): string | null {
  const match = window.location.hash.match(/^#\/product\/([A-Za-z0-9_-]+)$/);
  return match?.[1] ?? null;
}

function useProductSlug(): string | null {
  const [slug, setSlug] = useState<string | null>(() => slugFromHash());
  useEffect(() => {
    const onChange = () => {
      setSlug(slugFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return slug;
}

function fallbackDescription(deal: Deal): string {
  const discount =
    deal.oldPriceCents && deal.discountPct
      ? ` ფასი დაცემულია ${eur(deal.oldPriceCents)}-დან ${eur(deal.priceCents)}-მდე (−${deal.discountPct}%).`
      : ` ფასი ${eur(deal.priceCents)}-ია.`;
  return `ეს არის ${deal.category} „${deal.title}“ მაღაზიიდან ${deal.storeName}.${discount} დეტალური მახასიათებლები და ხელმისაწვდომობა მაღაზიის გვერდზე გადაამოწმე.`;
}

function DiscountBadge({ deal, large = false }: { deal: Deal; large?: boolean }) {
  return (
    <span
      className={`absolute left-2 top-2 rounded-full bg-[#4a1220] font-bold text-[#ffd98a] ${large ? "px-3 py-1.5 text-base" : "px-2.5 py-1 text-sm"}`}
    >
      {deal.discountPct ? `−${deal.discountPct}%` : "OUTLET"}
    </span>
  );
}

function ProductPage({ slug, deals }: { slug: string; deals: Deal[] }) {
  const fromList = deals.find((d) => d.slug === slug) ?? null;
  const query = useQuery({
    queryKey: ["deal", slug],
    queryFn: () => api.getDeal({ slug }),
    staleTime: 5 * 60 * 1000,
  });
  const deal = query.data?.deal ?? fromList;
  const description = query.data?.deal?.descriptionKa ?? deal?.descriptionKa ?? null;

  if (!deal) {
    return (
      <main className="mx-auto max-w-3xl px-4 pb-10">
        <a href="#/" className="mt-4 inline-block py-1 font-semibold text-[var(--accent)]">
          ← ყველა ფასდაკლება
        </a>
        <div className="py-16 text-center">
          <p className="font-serif text-xl font-bold">
            {query.isPending ? "იტვირთება…" : "ეს პროდუქტი ვეღარ მოიძებნა"}
          </p>
          {!query.isPending ? (
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
              შესაძლოა ფასდაკლება დამთავრდა ან ნივთი გაიყიდა. ნახე სხვა ფასდაკლებები.
            </p>
          ) : null}
        </div>
      </main>
    );
  }

  const saving = deal.oldPriceCents ? deal.oldPriceCents - deal.priceCents : null;
  const related = deals
    .filter((d) => d.slug !== deal.slug && (d.storeKey === deal.storeKey || d.category === deal.category))
    .sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0))
    .slice(0, 8);

  const facts: [string, string][] = [
    ["მაღაზია", deal.storeName],
    ["კატეგორია", deal.category],
    ["ფასი", eur(deal.priceCents)],
    ...(deal.oldPriceCents ? ([["ძველი ფასი", eur(deal.oldPriceCents)]] as [string, string][]) : []),
    ...(deal.discountPct ? ([["ფასდაკლება", `−${deal.discountPct}%`]] as [string, string][]) : []),
    ...(saving ? ([["დანაზოგი", eur(saving)]] as [string, string][]) : []),
    ["ბოლო შემოწმება", fmtTime(deal.fetchedAt) ?? "—"],
  ];

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10">
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <a href="#/" className="inline-block py-1 font-semibold text-[var(--accent)]">
          ← ყველა ფასდაკლება
        </a>
        <ShopAdminLink variant="inline" />
      </div>

      <div className="mt-2 grid gap-6 sm:grid-cols-2">
        <div className="relative aspect-square overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-white">
          {deal.image ? (
            <img src={deal.image} alt={deal.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-4 text-center text-sm text-[var(--dim)]">
              ფოტო ვერ ჩაიტვირთა
            </div>
          )}
          <DiscountBadge deal={deal} large />
        </div>

        <div className="flex flex-col">
          <p className="text-sm font-semibold uppercase tracking-wide text-[var(--gold)]">
            {deal.storeName} · {deal.category}
          </p>
          <h1 className="mt-1 font-serif text-2xl font-bold leading-tight sm:text-3xl">{deal.title}</h1>

          <p className="mt-4 flex flex-wrap items-baseline gap-x-3">
            <span className="text-4xl font-bold">{eur(deal.priceCents)}</span>
            {deal.oldPriceCents ? (
              <span className="text-lg text-[var(--dim)] line-through">{eur(deal.oldPriceCents)}</span>
            ) : null}
            {deal.discountPct ? (
              <span className="rounded-full bg-[#4a1220] px-2.5 py-1 text-sm font-bold text-[#ffd98a]">
                −{deal.discountPct}%
              </span>
            ) : null}
          </p>
          {saving ? <p className="mt-1 text-sm font-semibold text-[var(--gold)]">ზოგავ {eur(saving)}-ს</p> : null}

          <h2 className="mt-6 font-serif text-lg font-bold">აღწერა</h2>
          <p className="mt-1 leading-7 text-[var(--text)]" role="status">
            {description ?? (query.isPending ? "აღწერა იტვირთება…" : fallbackDescription(deal))}
          </p>

          <h2 className="mt-6 font-serif text-lg font-bold">წონა და ზომები</h2>
          <dl className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
            {(
              [
                ["წონა", deal.weight],
                ["ზომები (სმ)", deal.dimensionsCm],
                ["ზომა", deal.size],
              ] as [string, string | null][]
            ).map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-sm text-[var(--dim)]">{label}</dt>
                <dd className={`text-right ${value ? "font-semibold" : "text-[var(--dim)]"}`}>
                  {value ?? (deal.specsChecked ? "მაღაზიას არ უწერია" : "ჯერ არ შემოწმებულა")}
                </dd>
              </div>
            ))}
          </dl>

          <h2 className="mt-6 font-serif text-lg font-bold">სრული მონაცემები</h2>
          {deal.details.length > 0 ? (
            <dl className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
              {deal.details.map((entry) => (
                <div key={entry.label} className="py-2.5">
                  <dt className="text-sm text-[var(--dim)]">{entry.label}</dt>
                  <dd className={`mt-0.5 leading-6 ${entry.value ? "font-medium" : "text-[var(--dim)]"}`}>
                    {entry.value ?? "მაღაზიას არ უწერია"}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 text-sm text-[var(--dim)]">
              {deal.specsChecked
                ? "მაღაზიას დამატებითი მონაცემები არ უწერია."
                : "მონაცემები ჯერ არ შემოწმებულა — განახლებისას დაემატება."}
            </p>
          )}

          <dl className="mt-6 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-sm text-[var(--dim)]">{label}</dt>
                <dd className="text-right font-semibold">{value}</dd>
              </div>
            ))}
          </dl>

          <a
            href={deal.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 rounded-full bg-[#4a1220] px-6 py-3.5 text-center text-lg font-bold text-[#ffd98a]"
          >
            მაღაზიაში ნახვა / ყიდვა ↗
          </a>
          <p className="mt-3 text-center text-xs text-[var(--dim)]">
            ფასი მაღაზიის საიტიდანაა ბოლო შემოწმების მომენტში — ყიდვამდე მაღაზიის გვერდზე გადაამოწმე.
          </p>
        </div>
      </div>

      {related.length > 0 ? (
        <section aria-label="მსგავსი ნივთები" className="mt-10">
          <h2 className="font-serif text-xl font-bold">მსგავსი ნივთები</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((d) => (
              <DealCard key={d.id} deal={d} />
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const slug = useProductSlug();
  const [store, setStore] = useState("all");
  const [category, setCategory] = useState("ყველა");
  const [sort, setSort] = useState<SortKey>("discount");
  const autoRefreshed = useRef(false);

  const query = useQuery({
    queryKey: ["deals"],
    queryFn: () => api.listDeals({}),
    refetchInterval: (q) => {
      const d = q.state.data;
      return d && d.status.running ? 15000 : false;
    },
  });

  const refresh = useMutation({
    mutationFn: () => api.refreshDeals({}),
    onError: () => {},
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["deals"] }),
  });

  const data = query.data;
  const running = Boolean(data?.status.running) || refresh.isPending;

  useEffect(() => {
    if (!data || autoRefreshed.current) return;
    const neverChecked = !data.status.asOf && !data.status.attemptedAt;
    if (data.deals.length === 0 && neverChecked && !running) {
      autoRefreshed.current = true;
      refresh.mutate();
    }
  }, [data, running, refresh]);

  const filtered = useMemo(() => {
    const deals = (data?.deals ?? []).filter(
      (d) => (store === "all" || d.storeKey === store) && (category === "ყველა" || d.category === category),
    );
    const sorted = [...deals].sort((a, b) =>
      sort === "priceAsc"
        ? a.priceCents - b.priceCents
        : sort === "priceDesc"
          ? b.priceCents - a.priceCents
          : (b.discountPct ?? 0) - (a.discountPct ?? 0) || a.priceCents - b.priceCents,
    );
    return sorted;
  }, [data, store, category, sort]);

  if (slug) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <ProductPage slug={slug} deals={data?.deals ?? []} />
      </div>
    );
  }

  const maxDiscount = Math.max(0, ...(data?.deals.map((d) => d.discountPct ?? 0) ?? [0]));
  const updatedAt = data?.status.asOf ?? null;
  const error = data?.status.error ?? null;
  const storesWithDeals = (data?.stores ?? []).filter((s) => filtered.some((d) => d.storeKey === s.key));
  const emptyStores = (data?.stores ?? []).filter((s) => s.count === 0);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-4 pb-10">
        <section className="mt-4 rounded-[var(--radius)] bg-[#4a1220] px-5 py-6 text-[#fff7ee]">
          <h1 className="font-serif text-2xl font-bold leading-tight sm:text-3xl">
            სამკაულები 50 €-მდე ფასდაკლებით
          </h1>
          <p className="mt-2 text-sm text-[#e8c9d2]">
            {data
              ? `${data.deals.length} ნივთი ${data.stores.filter((s) => s.count > 0).length} მაღაზიაში · სულ ${data.stores.length} ცნობილი ბრენდი მოწმდება${maxDiscount ? ` · მაქსიმალური ფასდაკლება −${maxDiscount}%` : ""} · დააჭირე ნივთს მისი გვერდისთვის`
              : "იტვირთება…"}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => refresh.mutate()}
              disabled={running}
              className="rounded-full bg-[#ffd98a] px-5 py-2.5 font-bold text-[#4a1220] disabled:opacity-60"
            >
              {running ? "განახლება მიმდინარეობს…" : "↻ ახლა განახლება"}
            </button>
            <ShopAdminLink variant="hero" />
            <p className="text-sm text-[#e8c9d2]" role="status">
              {running
                ? "მაღაზიები მოწმდება — ახალი ფასდაკლებები თავისით გამოჩნდება."
                : updatedAt
                  ? `ბოლო განახლება: ${fmtTime(updatedAt)} · ყოველ დილით ავტომატურად ახლდება`
                  : "ყოველ დილით ავტომატურად ახლდება"}
            </p>
          </div>
          <p className="mt-3 text-sm text-[#e8c9d2]">
            განახლებისას ახალი ფასდაკლებები ემატება — ნივთი საიტზე რჩება, სანამ აქციაშია, და მხოლოდ
            აქციის დამთავრებისას იშლება.
          </p>
          {error && !running ? <p className="mt-3 text-sm text-[#ffb4a2]">{error}</p> : null}
        </section>

        <section aria-label="ფილტრები" className="sticky top-0 z-10 -mx-4 bg-[var(--bg)] px-4 py-3">
          <label className="flex items-center gap-2 text-sm font-semibold">
            მაღაზია / ბრენდი
            <select
              aria-label="მაღაზია / ბრენდი"
              value={store}
              onChange={(e) => setStore(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] sm:flex-none sm:min-w-64"
            >
              <option value="all">ყველა მაღაზია ({data?.stores.length ?? 0} ბრენდი)</option>
              {(data?.stores ?? []).map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                  {s.count > 0 ? ` · ${s.count} ნივთი` : " · ჯერ ცარიელია"}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={`rounded-full border px-3 py-1 text-sm ${category === c ? "border-[var(--gold)] bg-[var(--gold)] font-bold text-white" : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}
              >
                {c}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-2 text-sm text-[var(--dim)]">
              დალაგება
              <select
                aria-label="დალაგება"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]"
              >
                <option value="discount">ფასდაკლებით</option>
                <option value="priceAsc">ფასი: დაბლიდან</option>
                <option value="priceDesc">ფასი: მაღლიდან</option>
              </select>
            </label>
          </div>
        </section>

        {query.isPending ? (
          <p className="py-16 text-center text-[var(--dim)]">იტვირთება…</p>
        ) : query.error ? (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">მონაცემები ვერ ჩაიტვირთა.</p>
            <button
              type="button"
              onClick={() => query.refetch()}
              className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]"
            >
              თავიდან ცდა
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <p className="font-serif text-xl font-bold">
              {running ? "მაღაზიები მოწმდება…" : "ამ არჩევანით ფასდაკლება ვერ მოიძებნა"}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
              {running
                ? "რამდენიმე წუთში აქ გამოჩნდება 50 €-მდე დაცემული სამკაულები ფოტოებით."
                : "სცადე სხვა მაღაზია ან კატეგორია, ან დააჭირე განახლებას."}
            </p>
          </div>
        ) : (
          storesWithDeals.map((s) => (
            <section key={s.key} aria-label={s.name} className="mt-6">
              <h2 className="font-serif text-xl font-bold">
                {s.name}
                <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                  {filtered.filter((d) => d.storeKey === s.key).length} ნივთი
                </span>
              </h2>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {filtered
                  .filter((d) => d.storeKey === s.key)
                  .map((deal) => (
                    <DealCard key={deal.id} deal={deal} />
                  ))}
              </div>
            </section>
          ))
        )}

        {data && store === "all" && category === "ყველა" && emptyStores.length > 0 && filtered.length > 0 ? (
          <details className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <summary className="cursor-pointer py-1 font-semibold">
              კიდევ {emptyStores.length} ბრენდი მოწმდება — ახლა 50 €-მდე ფასდაკლება არ ჩანს
            </summary>
            {emptyStores.map((s) => (
              <p key={s.key} className="py-1 text-sm text-[var(--dim)]">
                <span className="font-semibold text-[var(--text)]">{s.name}</span> —{" "}
                {running ? "მოწმდება…" : "ახლა 50 €-მდე ფასდაკლება არ ჩანს"}
              </p>
            ))}
          </details>
        ) : null}

        <p className="mt-8 text-center text-xs text-[var(--dim)]">
          ფასები მაღაზიების საიტებიდანაა ბოლო შემოწმების მომენტში — ყიდვამდე მაღაზიის გვერდზე გადაამოწმე.
        </p>
      </main>
    </div>
  );
}
