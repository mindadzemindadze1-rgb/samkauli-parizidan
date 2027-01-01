import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Catalog = ApiResponse<typeof api, "getCatalog">;
type Product = Catalog["products"][number];
type Store = Catalog["stores"][number];
type Sort = "new" | "priceAsc" | "priceDesc" | "discount" | "heelAsc" | "heelDesc" | "color";

// Swatch shown on the colour chips and cards; keys match the server's
// colour groups.
const COLOR_SWATCH: Record<string, string> = {
  black: "#17130f",
  white: "#ffffff",
  beige: "#d9c3a5",
  brown: "#7a4a2b",
  grey: "#8a8a8a",
  red: "#b01e28",
  pink: "#ef9db8",
  orange: "#e67a2e",
  yellow: "#f2c531",
  green: "#3e7d46",
  blue: "#2c5f9e",
  purple: "#7b4b94",
  metallic: "linear-gradient(135deg,#d3ab5e,#f4e3b2 45%,#b08a3c 70%,#e8d9a8)",
  multicolor: "conic-gradient(#b01e28,#e67a2e,#f2c531,#3e7d46,#2c5f9e,#7b4b94,#b01e28)",
  unknown: "repeating-linear-gradient(45deg,#cfc8bc 0 3px,#efe9df 3px 6px)",
};

const COLOR_LABEL: Record<string, string> = {
  black: "შავი",
  white: "თეთრი",
  beige: "ბეჟი / ნიუდი",
  brown: "ყავისფერი",
  grey: "ნაცრისფერი",
  red: "წითელი",
  pink: "ვარდისფერი",
  orange: "ნარინჯისფერი",
  yellow: "ყვითელი",
  green: "მწვანე",
  blue: "ლურჯი",
  purple: "იისფერი",
  metallic: "მეტალიკი",
  multicolor: "მრავალფერიანი",
  unknown: "ფერი არ წერია",
};

function ColorDot({ group, size = "h-3 w-3" }: { group: string; size?: string }) {
  return (
    <span
      aria-hidden
      className={`${size} shrink-0 rounded-full ring-1 ring-black/25`}
      style={{ background: COLOR_SWATCH[group] ?? COLOR_SWATCH.unknown }}
    />
  );
}

const CATEGORIES: { key: string; label: string }[] = [
  { key: "all", label: "ყველა" },
  { key: "heels", label: "მაღალქუსლიანი" },
  { key: "boots", label: "ჩექმა და ბოტილიონი" },
  { key: "low", label: "დაბალი" },
  { key: "sport", label: "სპორტული" },
  { key: "open", label: "ღია და სანდალი" },
  { key: "ballet", label: "ბალეტკა და მოკასინი" },
  { key: "other", label: "სხვა" },
];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  CATEGORIES.filter((c) => c.key !== "all").map((c) => [c.key, c.label]),
);

const PAGE = 120;

function fmtPrice(n: number): string {
  return `${n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })} €`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "ჯერ არ შემოწმებულა";
  const months = ["იან", "თებ", "მარ", "აპრ", "მაი", "ივნ", "ივლ", "აგვ", "სექ", "ოქტ", "ნოე", "დეკ"];
  const d = new Date(iso);
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function ProductCard({ p }: { p: Product }) {
  return (
    <article className="overflow-hidden rounded-xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
      <div className="relative aspect-square bg-white">
        {p.image ? (
          <img src={p.image} alt={`${p.brand} — ${p.name}`} className="h-full w-full object-contain" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] text-[var(--dim)]">
            ფოტო იტვირთება
          </div>
        )}
        {p.discountPct ? (
          <span className="absolute left-1 top-1 rounded-full bg-[var(--accent)] px-1.5 py-px text-[11px] font-bold text-[var(--on-accent)]">
            −{p.discountPct}%
          </span>
        ) : null}
        <span className="absolute right-1 top-1 rounded-full bg-black/75 px-1.5 py-px text-[11px] font-bold text-white">
          #{p.modelNo}
        </span>
        {p.heelCm !== null ? (
          <span className="absolute bottom-1 right-1 rounded-full bg-black/70 px-1.5 py-px text-[11px] font-semibold text-white">
            ქუსლი {p.heelCm} სმ
          </span>
        ) : null}
      </div>
      <div className="p-2">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-[var(--gold)]">{p.brand}</p>
        <h3 className="line-clamp-2 min-h-8 text-xs font-medium leading-4 text-[var(--text)]">{p.name}</h3>
        <p className="flex items-center gap-1 truncate text-[11px] text-[var(--dim)]">
          <ColorDot group={p.colorGroup} size="h-2.5 w-2.5" />
          <span className="truncate">
            {CATEGORY_LABEL[p.category] ?? p.category} · {p.store} · {p.color || p.colorLabel}
          </span>
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-sm font-bold text-[var(--text)]">{fmtPrice(p.priceEur)}</span>
          {p.oldPriceEur ? (
            <span className="text-[11px] text-[var(--dim)] line-through">{fmtPrice(p.oldPriceEur)}</span>
          ) : null}
        </div>
        <p className="mt-0.5 truncate text-[10px] text-[var(--dim)]">
          {p.status === "gone"
            ? "ამოწურულია მაღაზიაში"
            : p.statusCheckedAt
              ? `ფასი შემოწმდა: ${fmtDate(p.statusCheckedAt)}${p.status === "unknown" ? " · ვერ დადასტურდა" : ""}`
              : "ფასი ჯერ არ შემოწმებულა"}
        </p>
        <a
          href={p.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${p.brand} ${p.name} — მაღაზიაში ნახვა`}
          className="mt-1.5 flex min-h-8 items-center justify-center rounded-md bg-[var(--text)] px-2 text-xs font-semibold text-[var(--bg)]"
        >
          მაღაზიაში
        </a>
      </div>
    </article>
  );
}

function StoreRow({ s, onRefresh, refreshing }: { s: Store; onRefresh: (name: string) => void; refreshing: boolean }) {
  return (
    <li className="rounded-xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-[var(--text)]">{s.name}</h3>
          <p className="text-xs text-[var(--dim)]">{s.type}</p>
          <p className="mt-0.5 text-sm text-[var(--text)]">{s.address}</p>
          {s.brands && s.brands !== s.name ? (
            <p className="mt-0.5 line-clamp-2 text-xs text-[var(--dim)]">ბრენდები: {s.brands}</p>
          ) : null}
          <p className="mt-1 text-xs text-[var(--dim)]">
            {s.checkedAt ? `შემოწმდა: ${fmtDate(s.checkedAt)}` : "ჯერ არ შემოწმებულა"} · კატალოგში: {s.productCount} მოდელი
            {s.siteTotal ? ` · საიტზე სულ ~${s.siteTotal}` : ""}
            {s.siteTotal && s.productCount < s.siteTotal
              ? ` · კიდევ ~${s.siteTotal - s.productCount} შესაგროვებელი`
              : ""}
          </p>
          {s.siteTotal ? (
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
              role="progressbar"
              aria-valuenow={Math.min(100, Math.round((s.productCount / s.siteTotal) * 100))}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${s.name} — შეგროვების სიღრმე`}
            >
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${Math.min(100, Math.round((s.productCount / s.siteTotal) * 100))}%` }}
              />
            </div>
          ) : null}
          {s.checkNote ? <p className="mt-0.5 line-clamp-2 text-xs text-[var(--dim)]">{s.checkNote}</p> : null}
        </div>
        <span
          aria-hidden
          className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${s.checkedAt ? "bg-emerald-600" : "bg-[var(--border)]"}`}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {s.website ? (
          <a
            href={s.website}
            target="_blank"
            rel="noreferrer"
            aria-label={`${s.name} — ოფიციალური საიტი`}
            className="flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold text-[var(--accent)] ring-1 ring-[var(--border)]"
          >
            საიტი
          </a>
        ) : null}
        <button
          type="button"
          disabled={refreshing}
          onClick={() => onRefresh(s.name)}
          aria-label={`${s.name} — მოდელების განახლება`}
          className="min-h-9 rounded-lg px-3 text-sm font-semibold text-[var(--text)] ring-1 ring-[var(--border)] disabled:opacity-50"
        >
          მოდელების განახლება
        </button>
      </div>
    </li>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"catalog" | "stores">("catalog");
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [store, setStore] = useState("");
  const [color, setColor] = useState("");
  const [discountOnly, setDiscountOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const [shown, setShown] = useState(PAGE);
  const [storeSearch, setStoreSearch] = useState("");
  const [notice, setNotice] = useState("");

  const catalog = useQuery({
    queryKey: ["catalog", { category, search, brand, store, color, discountOnly, sort, shown }],
    queryFn: () =>
      api.getCatalog({ category, search, brand, store, color, discountOnly, sort, limit: shown, offset: 0 }),
    refetchInterval: 60000,
  });

  const refresh = useMutation({
    mutationFn: (storeNames: string[]) => api.refreshCatalog({ batchSize: 20, storeNames }),
    onSuccess: (r) => {
      setNotice(r.message);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => setNotice("განახლების დაწყება ვერ მოხერხდა. სცადე კიდევ ერთხელ."),
  });

  const backfill = useMutation({
    mutationFn: () => api.backfillImages({ limit: 30, spawnAgent: true }),
    onSuccess: (r) => {
      setNotice(r.message);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => setNotice("ფოტოების ჩამოტვირთვის დაწყება ვერ მოხერხდა. სცადე კიდევ ერთხელ."),
  });

  const analyzeColors = useMutation({
    mutationFn: () => api.analyzeColors({ limit: 360, force: false }),
    onSuccess: (r) => {
      setNotice(r.message);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => setNotice("ფერების შემოწმება ვერ მოხერხდა. სცადე კიდევ ერთხელ."),
  });

  const verify = useMutation({
    mutationFn: () => api.verifyProducts({ limit: 300 }),
    onSuccess: (r) => {
      setNotice(r.message);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => setNotice("ფასების შემოწმება ვერ მოხერხდა. სცადე კიდევ ერთხელ."),
  });

  const repair = useMutation({
    mutationFn: () => api.repairImages({ limit: 180 }),
    onSuccess: (r) => {
      setNotice(r.message);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => setNotice("ფოტოების გასწორება ვერ მოხერხდა. სცადე კიდევ ერთხელ."),
  });

  const data = catalog.data;
  const filteredStores = useMemo(() => {
    if (!data) return [];
    const q = storeSearch.trim().toLowerCase();
    if (!q) return data.stores;
    return data.stores.filter((s) =>
      `${s.name} ${s.brands} ${s.address} ${s.type}`.toLowerCase().includes(q),
    );
  }, [data, storeSearch]);

  const coverage = data && data.totalStores > 0 ? Math.round((data.checkedStores / data.totalStores) * 100) : 0;
  const heelSort = sort === "heelAsc" || sort === "heelDesc";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-3 pb-10">
        <header className="pt-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className="font-display text-xl font-bold leading-tight">ფეხსაცმელი პარიზიდან</h1>
            <p className="text-xs text-[var(--dim)]">
              <strong className="text-sm text-[var(--text)]">{data?.totalProducts ?? "…"}</strong> მოდელი ·{" "}
              {data?.checkedStores ?? 0}/{data?.totalStores ?? 149} მაღაზია · ფოტოთი {data?.withImages ?? 0}/
              {data?.totalProducts ?? 0} · ფერი ფოტოთი შემოწმებული {data?.colorsChecked ?? 0}/
              {data?.totalProducts ?? 0} · ფასი შემოწმებული {data?.verifiedCount ?? 0}/
              {data?.totalProducts ?? 0}
              {data?.goneCount ? ` · ამოწურული ${data.goneCount} (ნომრები შენარჩუნებულია)` : ""}
              {data?.lastSaveAt ? ` · ბოლო დამატება ${fmtDate(data.lastSaveAt)}` : ""}
            </p>
          </div>
          <div
            className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--border)]"
            role="progressbar"
            aria-valuenow={coverage}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="მაღაზიების შემოწმების პროგრესი"
          >
            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${coverage}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={refresh.isPending}
              onClick={() => refresh.mutate([])}
              className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50"
            >
              {refresh.isPending ? "იწყება…" : "მოდელების შეგროვება"}
            </button>
            {data && data.imageless > 0 ? (
              <button
                type="button"
                disabled={backfill.isPending}
                onClick={() => backfill.mutate()}
                className="min-h-9 rounded-lg bg-[var(--text)] px-3 text-xs font-bold text-[var(--bg)] disabled:opacity-50"
              >
                {backfill.isPending ? "ფოტოები იტვირთება…" : `ფოტოები აკლია ${data.imageless}-ს`}
              </button>
            ) : null}
            {data && data.colorsRemaining > 0 ? (
              <button
                type="button"
                disabled={analyzeColors.isPending}
                onClick={() => analyzeColors.mutate()}
                className="min-h-9 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)] disabled:opacity-50"
              >
                {analyzeColors.isPending
                  ? "ფერები მოწმდება ფოტოთი…"
                  : `ფერების შემოწმება ფოტოთი (დარჩა ${data.colorsRemaining})`}
              </button>
            ) : null}
            {data && data.unnormalizedImages > 0 ? (
              <button
                type="button"
                disabled={repair.isPending}
                onClick={() => repair.mutate()}
                className="min-h-9 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)] disabled:opacity-50"
              >
                {repair.isPending
                  ? "ფოტოები სწორდება…"
                  : `ფოტოების გასწორება გაზიარებისთვის (${data.unnormalizedImages})`}
              </button>
            ) : null}
            <button
              type="button"
              disabled={verify.isPending}
              onClick={() => verify.mutate()}
              className="min-h-9 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)] disabled:opacity-50"
            >
              {verify.isPending ? "ფასები მოწმდება…" : "ფასებისა და მარაგის შემოწმება"}
            </button>
            <details className="text-xs text-[var(--dim)]">
              <summary className="cursor-pointer font-semibold">როგორ მუშაობს</summary>
              <p className="mt-1 max-w-xl">
                კატალოგი ყოველ 2 საათში პარალელური აგენტებით ავტომატურად ივსება: თითოეული მაღაზიის ფასდაკლებებისა და კატეგორიების
                სიები ყველა გვერდით გადაიფურცლება, მიზანია 149-ვე მაღაზიის ყველა მოდელი. ფერი ორი გზით
                მოწმდება: მაღაზიის მითითებული ფერით და თავად ფოტოს პიქსელებით — ფონი იშლება და ფეხსაცმლის
                მთავარი ფერი იზომება. თუ მითითებული ფერი ფოტოს არ ემთხვევა (მაგ. შავი ფეხსაცმელი „წითლად“
                ეწერა), ფოტო იმარჯვებს, ამიტომ ფერის ღილაკზე მხოლოდ ის ფერი რჩება; დალაგებაში „ფერით“
                მსგავს ფერებს ერთად აწყობს. ახალი მოდელების ფერი დამატებისთანავე ავტომატურად მოწმდება.
                თითო მოდელს მუდმივი ნომერი აქვს (#1, #2, …) — ძებნაში ნომრის ჩაწერით ზუსტად ის მოდელი
                მოიძებნება, ახალი მოდელები შემდეგ ნომრებს იღებენ. მონიტორინგი ყოველ საათში ამოწმებს
                მოდელების ფასს, ფასდაკლებასა და მარაგს მაღაზიის გვერდზე: შეცვლილი ფასი ახლდება, დასრულებული
                ფასდაკლება იშლება, ამოწურული მოდელი კატალოგიდან გადის, მაგრამ ნომერი უცვლელი რჩება. ფოტოები ბარათებზე
                პატარა, ერთიანი ზომით ინახება, რომ საიტი სწრაფად იტვირთებოდეს და გაზიარების სინქრონიზაცია
                მუშაობდეს. ფასები მაღაზიების საიტებიდანაა — ყიდვამდე გვერდზე გადაამოწმე.
              </p>
            </details>
          </div>
          {notice ? (
            <p role="status" className="mt-1.5 text-xs font-medium text-[var(--accent)]">
              {notice}
            </p>
          ) : null}
        </header>

        <nav className="mt-3 flex gap-1.5" aria-label="განყოფილებები">
          {(
            [
              ["catalog", "კატალოგი"],
              ["stores", `მაღაზიები (${data?.totalStores ?? 149})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              aria-pressed={tab === key}
              className={`min-h-9 flex-1 rounded-lg px-3 text-sm font-bold ring-1 ring-[var(--border)] ${
                tab === key ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {catalog.isPending ? <p className="py-10 text-center text-sm text-[var(--dim)]">იტვირთება…</p> : null}
        {catalog.error ? (
          <p className="py-10 text-center text-sm text-[var(--accent)]">
            ჩატვირთვა ვერ მოხერხდა.{" "}
            <button type="button" onClick={() => catalog.refetch()} className="font-bold underline">
              კიდევ სცადე
            </button>
          </p>
        ) : null}

        {data && tab === "catalog" ? (
          <>
            <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="კატეგორიები">
              {CATEGORIES.map((c) => {
                const count = c.key === "all" ? data.totalProducts : (data.categoryCounts[c.key] ?? 0);
                return (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={category === c.key}
                    onClick={() => {
                      setCategory(c.key);
                      setShown(PAGE);
                    }}
                    className={`min-h-8 rounded-full px-2.5 text-xs font-semibold ring-1 ring-[var(--border)] ${
                      category === c.key
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "bg-[var(--surface)] text-[var(--text)]"
                    }`}
                  >
                    {c.label} · {count}
                  </button>
                );
              })}
            </div>

            <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="ფერები">
              <button
                type="button"
                aria-pressed={color === ""}
                onClick={() => {
                  setColor("");
                  setShown(PAGE);
                }}
                className={`flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ring-[var(--border)] ${
                  color === ""
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                ყველა ფერი
              </button>
              {(color && !data.colors.some((c) => c.key === color)
                ? [{ key: color, label: COLOR_LABEL[color] ?? color, count: 0 }, ...data.colors]
                : data.colors
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={color === c.key}
                  aria-label={`ფერი: ${c.label}, ${c.count} მოდელი`}
                  onClick={() => {
                    setColor(color === c.key ? "" : c.key);
                    setShown(PAGE);
                  }}
                  className={`flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ${
                    color === c.key
                      ? "bg-[var(--text)] text-[var(--bg)] ring-[var(--text)]"
                      : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"
                  }`}
                >
                  <ColorDot group={c.key} />
                  {c.label} · {c.count}
                </button>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              <input
                {...FIELDS.getCatalog.search}
                aria-label="ძებნა ნომრის, მოდელის, ბრენდის ან მაღაზიის მიხედვით"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setShown(PAGE);
                }}
                placeholder="ძებნა: ნომერი (#123), escarpin, Jonak…"
                className="col-span-2 min-h-9 rounded-lg bg-[var(--surface)] px-2.5 text-sm text-[var(--text)] ring-1 ring-[var(--border)] sm:col-span-1"
              />
              <select
                aria-label="დალაგება"
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                className="min-h-9 rounded-lg bg-[var(--surface)] px-1.5 text-sm text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                <option value="new">ახალი დამატებული</option>
                <option value="color">ფერით: მსგავსი ფერები ერთად</option>
                <option value="heelAsc">ქუსლის სიგრძით: დაბლიდან მაღლა</option>
                <option value="heelDesc">ქუსლის სიგრძით: მაღლიდან დაბლა</option>
                <option value="discount">ფასდაკლებით</option>
                <option value="priceAsc">ფასი: დაბლიდან</option>
                <option value="priceDesc">ფასი: მაღლიდან</option>
              </select>
              <select
                aria-label="ბრენდი"
                value={brand}
                onChange={(e) => {
                  setBrand(e.target.value);
                  setShown(PAGE);
                }}
                className="min-h-9 rounded-lg bg-[var(--surface)] px-1.5 text-sm text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                <option value="">ყველა ბრენდი</option>
                {data.brands.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.count})
                  </option>
                ))}
              </select>
              <select
                aria-label="მაღაზია"
                value={store}
                onChange={(e) => {
                  setStore(e.target.value);
                  setShown(PAGE);
                }}
                className="min-h-9 rounded-lg bg-[var(--surface)] px-1.5 text-sm text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                <option value="">ყველა მაღაზია</option>
                {data.stores
                  .filter((s) => s.productCount > 0)
                  .map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.productCount})
                    </option>
                  ))}
              </select>
              <label className="flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--surface)] px-2.5 text-xs font-semibold ring-1 ring-[var(--border)]">
                <input
                  type="checkbox"
                  checked={discountOnly}
                  onChange={(e) => {
                    setDiscountOnly(e.target.checked);
                    setShown(PAGE);
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                მხოლოდ ფასდაკლებული
              </label>
            </div>

            <p className="mt-2 text-xs text-[var(--dim)]">
              ნაპოვნია {data.totalFiltered} მოდელი
              {heelSort
                ? ` · ქუსლის სიგრძე მითითებულია ${data.heelKnown} მოდელზე, დანარჩენები ბოლოშია`
                : ""}
            </p>

            {data.products.length === 0 ? (
              <div className="mt-3 rounded-xl bg-[var(--surface)] p-6 text-center ring-1 ring-[var(--border)]">
                <p className="font-display text-lg font-bold">
                  {data.totalProducts === 0 ? "მოდელები ახლა გროვდება" : "ამ ფილტრით მოდელი ვერ მოიძებნა"}
                </p>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {data.totalProducts === 0
                    ? "პირველი მაღაზიების შემოწმება მიმდინარეობს — მოდელები აქ ეტაპობრივად გამოჩნდება."
                    : "სცადე სხვა კატეგორია ან გაასუფთავე ფილტრები."}
                </p>
                {data.totalProducts > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCategory("all");
                      setSearch("");
                      setBrand("");
                      setStore("");
                      setColor("");
                      setDiscountOnly(false);
                    }}
                    className="mt-3 min-h-10 rounded-lg bg-[var(--text)] px-4 text-sm font-bold text-[var(--bg)]"
                  >
                    ფილტრების გასუფთავება
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {data.products.map((p) => (
                    <ProductCard key={p.id} p={p} />
                  ))}
                </div>
                {data.totalFiltered > data.products.length ? (
                  <button
                    type="button"
                    onClick={() => setShown((s) => s + PAGE)}
                    className="mt-4 min-h-11 w-full rounded-lg bg-[var(--surface)] text-sm font-bold ring-1 ring-[var(--border)]"
                  >
                    მეტი მოდელის ჩვენება ({data.products.length} / {data.totalFiltered})
                  </button>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {data && tab === "stores" ? (
          <>
            <input
              aria-label="მაღაზიის ძებნა"
              value={storeSearch}
              onChange={(e) => setStoreSearch(e.target.value)}
              placeholder="მაღაზიის ძებნა: Jonak, Montaigne, outlet…"
              className="mt-3 min-h-10 w-full rounded-lg bg-[var(--surface)] px-3 text-sm text-[var(--text)] ring-1 ring-[var(--border)]"
            />
            <p className="mt-2 text-xs text-[var(--dim)]">
              {filteredStores.length} მაღაზია · მწვანე წერტილი — უკვე შემოწმებული
            </p>
            <ul className="mt-2 grid gap-2 md:grid-cols-2">
              {filteredStores.map((s) => (
                <StoreRow
                  key={s.name}
                  s={s}
                  refreshing={refresh.isPending}
                  onRefresh={(name) => refresh.mutate([name])}
                />
              ))}
            </ul>
          </>
        ) : null}
      </main>
    </div>
  );
}
