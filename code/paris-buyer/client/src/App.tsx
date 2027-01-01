import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  BadgeCheck,
  Calculator as CalculatorIcon,
  ClipboardList,
  CreditCard,
  Instagram,
  Lightbulb,
  MessageCircle,
  PackageCheck,
  Plane,
  Search,
  Send,
  Settings as SettingsIcon,
  ShoppingBag,
  Store,
  Trash2,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import heroImg from "./assets/hero.webp";
import bagsImg from "./assets/bags.jpg";
import shoesImg from "./assets/shoes.jpg";
import clothingImg from "./assets/clothing.jpg";
import beautyImg from "./assets/beauty.jpg";

setFailureNoticeText(() => "რაღაც ვერ მოხერხდა. სცადე თავიდან.");

const FIELDS = actionFields<typeof Actions>();

type Site = ApiResponse<typeof api, "getSite">;
type Order = ApiResponse<typeof api, "listOrders">["orders"][number];
type Status = Order["status"];

const CATEGORIES = [
  { name: "ჩანთები", img: bagsImg, alt: "ჩანთები პარიზულ ბუტიკში", hint: "ტყავის ჩანთები, საფულეები" },
  { name: "ფეხსაცმელი", img: shoesImg, alt: "ფეხსაცმლის განყოფილება პარიზში", hint: "ბოტები, ტუფლები, კედები" },
  { name: "ტანსაცმელი", img: clothingImg, alt: "ტანსაცმელი პარიზულ ბუტიკში", hint: "კაბები, პალტოები, ჯინსი" },
  { name: "კოსმეტიკა და სუნამო", img: beautyImg, alt: "სუნამოების ბუტიკი", hint: "სუნამო, მოვლა, მაკიაჟი" },
] as const;

const EXTRA_CATEGORIES = ["აქსესუარები", "ბავშვებისთვის", "სხვა"] as const;
const ALL_CATEGORIES: string[] = [...CATEGORIES.map((c) => c.name), ...EXTRA_CATEGORIES];

const BRANDS = [
  "Sézane", "Sandro", "Maje", "Claudie Pierlot", "Lancel", "Longchamp",
  "Repetto", "Jonak", "Isabel Marant", "A.P.C.", "Zadig & Voltaire",
  "The Kooples", "ba&sh", "IRO", "Vanessa Bruno", "Polène",
];

const STATUS_LABELS: Record<Status, string> = {
  new: "ახალი",
  quoted: "ფასი გაგზავნილია",
  paid: "გადახდილია",
  purchased: "ნაყიდია პარიზში",
  shipped: "გამოგზავნილია",
  delivered: "ჩაბარებულია",
  cancelled: "გაუქმებულია",
};
const STATUSES = Object.keys(STATUS_LABELS) as Status[];

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-sm font-medium text-[var(--text)] mb-1.5";

function eur(n: number) {
  return `${n.toLocaleString("ka-GE", { maximumFractionDigits: 2 })} €`;
}

export function App() {
  const site = useQuery({ queryKey: ["site"], queryFn: () => api.getSite({}) });
  const [view, setView] = useState<"shop" | "orders" | "concept" | "settings">("shop");

  if (site.isPending) {
    return (
      <div className="min-h-screen bg-[var(--bg)] px-4 py-16 text-center text-[var(--dim)]">
        იტვირთება…
      </div>
    );
  }
  if (site.error || !site.data) {
    return (
      <div className="min-h-screen bg-[var(--bg)] px-4 py-16 text-center">
        <p className="text-[var(--text)]">გვერდი ვერ ჩაიტვირთა.</p>
        <button
          type="button"
          onClick={() => site.refetch()}
          className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)]"
        >
          თავიდან ცდა
        </button>
      </div>
    );
  }

  const { settings, isOwner } = site.data;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {isOwner && (
        <nav
          aria-label="მფლობელის მენიუ"
          className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)]/95 px-3 py-2 pt-safe backdrop-blur"
        >
          {(
            [
              ["shop", "მაღაზია", Store],
              ["orders", "შეკვეთები", ClipboardList],
              ["concept", "კონცეფცია", Lightbulb],
              ["settings", "პარამეტრები", SettingsIcon],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              aria-pressed={view === key}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium ${
                view === key
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface-alt)] text-[var(--text)]"
              }`}
            >
              <Icon size={16} aria-hidden /> {label}
            </button>
          ))}
        </nav>
      )}

      {view === "shop" && <Shop settings={settings} />}
      {view === "orders" && isOwner && <Orders />}
      {view === "concept" && isOwner && <Concept settings={settings} />}
      {view === "settings" && isOwner && <SettingsForm settings={settings} />}
    </div>
  );
}

/* ---------------------------------- Shop ---------------------------------- */

function Shop({ settings }: { settings: Site["settings"] }) {
  const [category, setCategory] = useState<string>("ჩანთები");
  const formRef = useRef<HTMLDivElement>(null);

  const pickCategory = (name: string) => {
    setCategory(name);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="pb-10">
      {/* Hero */}
      <header className="relative">
        <img
          src={heroImg}
          alt="ქალი საყიდლებით პარიზის ქუჩაში ბუტიკების წინ"
          className="h-[62vh] min-h-[420px] w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 px-5 pb-7 pt-safe text-white">
          <p className="font-serif text-lg italic text-white/85">{settings.businessName}</p>
          <h1 className="mt-1 font-serif text-4xl font-semibold leading-tight">
            პარიზიდან —<br />
            შენს კარამდე
          </h1>
          <p className="mt-3 max-w-md text-base text-white/90">{settings.tagline}</p>
          <button
            type="button"
            onClick={() => formRef.current?.scrollIntoView({ behavior: "smooth" })}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 text-base font-semibold text-[var(--on-accent)] shadow-lg"
          >
            <ShoppingBag size={19} aria-hidden /> შეუკვეთე
          </button>
        </div>
      </header>

      {/* Trust strip */}
      <section aria-label="რატომ ჩვენ" className="grid grid-cols-3 gap-2 px-4 pt-5 text-center">
        {[
          [BadgeCheck, "ორიგინალი პარიზის მაღაზიებიდან"],
          [CreditCard, "გადახდა ფასის დადასტურების შემდეგ"],
          [Plane, "მიწოდება საქართველოში"],
        ].map(([Icon, text]) => {
          const I = Icon as typeof BadgeCheck;
          return (
            <div key={text as string} className="rounded-2xl bg-[var(--surface)] px-2 py-3.5">
              <I size={22} className="mx-auto text-[var(--gold)]" aria-hidden />
              <p className="mt-1.5 text-xs font-medium leading-snug">{text as string}</p>
            </div>
          );
        })}
      </section>

      {/* How it works */}
      <section className="px-5 pt-10">
        <h2 className="font-serif text-2xl font-semibold">როგორ მუშაობს</h2>
        <p className="mt-2 text-[var(--dim)]">
          მარაგი წინასწარ არ გვაქვს — ნივთს ვყიდულობთ პარიზში მხოლოდ შენი შეკვეთისა და
          გადახდის შემდეგ. ამიტომ ფასი ყოველთვის მაღაზიის მიმდინარე ფასია, ფასდაკლებების
          ჩათვლით.
        </p>
        <ol className="mt-5 space-y-4">
          {[
            [Send, "მოგვწერე, რა გინდა", "შეავსე ფორმა: ბრენდი, ნივთი, ზომა/ფერი და თუ გაქვს — ბმული მაღაზიის საიტიდან."],
            [Search, "ვამოწმებთ და ფასს გიგზავნით", "ვამოწმებთ ხელმისაწვდომობას პარიზში და გიგზავნით საბოლოო ფასს — ნივთი + მომსახურება + მიწოდება."],
            [CreditCard, "იხდი წინასწარ", settings.paymentNote],
            [PackageCheck, "ვყიდულობთ და გიგზავნით", `ვყიდულობთ ნივთს, გიგზავნით ქვითრის ფოტოს და ვაგზავნით საქართველოში. ${settings.deliveryNote}`],
          ].map(([Icon, title, text], i) => {
            const I = Icon as typeof Send;
            return (
              <li key={title as string} className="flex gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <I size={20} aria-hidden />
                </div>
                <div>
                  <h3 className="font-semibold">
                    {i + 1}. {title as string}
                  </h3>
                  <p className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">{text as string}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Categories */}
      <section className="px-5 pt-10">
        <h2 className="font-serif text-2xl font-semibold">რა შეგიძლია შეუკვეთო</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {CATEGORIES.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => pickCategory(c.name)}
              aria-label={`შეუკვეთე: ${c.name}`}
              className="group relative overflow-hidden rounded-2xl text-left"
            >
              <img src={c.img} alt={c.alt} className="aspect-[4/5] w-full object-cover" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
              <span className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                <span className="block font-serif text-lg font-semibold">{c.name}</span>
                <span className="block text-xs text-white/85">{c.hint}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXTRA_CATEGORIES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => pickCategory(name)}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      {/* Brands */}
      <section className="px-5 pt-10">
        <h2 className="font-serif text-2xl font-semibold">ბრენდები პარიზიდან</h2>
        <p className="mt-2 text-sm text-[var(--dim)]">
          ამ და სხვა ფრანგული თუ ევროპული ბრენდების შეკვეთა შეგიძლია — განსაკუთრებით
          ფასდაკლებების (soldes) და აუთლეტების ფასებით.
        </p>
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2.5 font-serif text-lg">
          {BRANDS.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      </section>

      <Calculator settings={settings} />

      {/* Order form */}
      <div ref={formRef} className="scroll-mt-16 px-5 pt-10">
        <h2 className="font-serif text-2xl font-semibold">შეკვეთის მოთხოვნა</h2>
        <p className="mt-2 text-sm text-[var(--dim)]">
          შეავსე ფორმა და დაგიკავშირდებით ხელმისაწვდომობისა და საბოლოო ფასის დასადასტურებლად.
          გადახდა მხოლოდ ამის შემდეგ.
        </p>
        <OrderForm category={category} setCategory={setCategory} />
      </div>

      {/* FAQ */}
      <section className="px-5 pt-10">
        <h2 className="font-serif text-2xl font-semibold">ხშირი კითხვები</h2>
        <div className="mt-3 divide-y divide-[var(--border)]">
          {[
            [
              "რატომ არის გადახდა წინასწარი?",
              "ნივთს შენთვის ვყიდულობთ პარიზში კონკრეტული ზომითა და ფერით, ამიტომ გადახდა ყიდვამდე ხდება. ჯერ ყოველთვის ვამოწმებთ ხელმისაწვდომობას და საბოლოო ფასს გიგზავნით — გადაწყვეტილებას ამის შემდეგ იღებ.",
            ],
            [
              "რა ხდება, თუ ნივთი აღარ არის მარაგში?",
              "თუ გადახდამდე აღმოჩნდა, რომ ნივთი აღარ არის, არაფერს იხდი. თუ გადახდის შემდეგ მაღაზიამ შეკვეთა გააუქმა, თანხას სრულად გიბრუნებთ ან ალტერნატივას გთავაზობთ — როგორც შენ აირჩევ.",
            ],
            [
              "რისგან შედგება საბოლოო ფასი?",
              `მაღაზიის ფასი + ჩვენი მომსახურება (${settings.commissionPct}%, მინიმუმ ${eur(settings.minFeeEur)}) + მიწოდება საქართველოში. საბოლოო თანხას ყოველთვის წინასწარ, გადახდამდე გიდასტურებთ.`,
            ],
            [
              "რამდენ ხანში ჩამოვა?",
              settings.deliveryNote,
            ],
            [
              "შეიძლება ზომის შეცვლა ან დაბრუნება?",
              "ნივთი შენი შეკვეთით იყიდება, ამიტომ ზომა და ფერი წინასწარ კარგად შეამოწმე. დაბრუნება შესაძლებელია მხოლოდ იმ შემთხვევაში, თუ მაღაზიის წესები ამას იძლევა და ნივთი ჯერ კიდევ პარიზშია.",
            ],
          ].map(([q, a]) => (
            <details key={q} className="py-1">
              <summary className="cursor-pointer py-2.5 font-medium">{q}</summary>
              <p className="pb-3 text-sm leading-relaxed text-[var(--dim)]">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <Footer settings={settings} />
    </main>
  );
}

function Calculator({ settings }: { settings: Site["settings"] }) {
  const [price, setPrice] = useState("");
  const value = Number(price.replace(",", "."));
  const valid = price.trim() !== "" && Number.isFinite(value) && value > 0;
  const fee = valid ? Math.max((value * settings.commissionPct) / 100, settings.minFeeEur) : 0;

  return (
    <section className="mx-5 mt-10 rounded-3xl bg-[var(--surface-alt)] p-5">
      <h2 className="flex items-center gap-2 font-serif text-xl font-semibold">
        <CalculatorIcon size={20} className="text-[var(--gold)]" aria-hidden /> ფასის კალკულატორი
      </h2>
      <p className="mt-1.5 text-sm text-[var(--dim)]">
        ჩაწერე ნივთის ფასი მაღაზიაში და ნახე სავარაუდო ჯამი მიწოდების გარეშე.
      </p>
      <label htmlFor="calc-price" className={`${labelCls} mt-4`}>
        ნივთის ფასი (€)
      </label>
      <input
        id="calc-price"
        inputMode="decimal"
        placeholder="მაგ. 120"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
        className={inputCls}
      />
      {valid && (
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-[var(--dim)]">ნივთი</dt>
            <dd>{eur(value)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[var(--dim)]">
              მომსახურება ({settings.commissionPct}%, მინ. {eur(settings.minFeeEur)})
            </dt>
            <dd>{eur(fee)}</dd>
          </div>
          <div className="flex justify-between border-t border-[var(--border)] pt-2 text-base font-semibold">
            <dt>ჯამი მიწოდების გარეშე</dt>
            <dd>{eur(value + fee)}</dd>
          </div>
          <p className="pt-1 text-xs text-[var(--dim)]">
            მიწოდება ცალკე ემატება და ზუსტ საბოლოო ფასს შეკვეთის დადასტურებისას გეტყვით.
          </p>
        </dl>
      )}
    </section>
  );
}

function OrderForm({
  category,
  setCategory,
}: {
  category: string;
  setCategory: (c: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [brand, setBrand] = useState("");
  const [item, setItem] = useState("");
  const [link, setLink] = useState("");
  const [sizeColor, setSizeColor] = useState("");
  const [budget, setBudget] = useState("");
  const [city, setCity] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [doneId, setDoneId] = useState<number | null>(null);

  const submit = useMutation({
    mutationFn: () =>
      api.submitOrder({
        customerName: name.trim(),
        contact: contact.trim(),
        category,
        brand: brand.trim(),
        item: item.trim(),
        link: link.trim(),
        sizeColor: sizeColor.trim(),
        budgetEur: budget.trim() ? Number(budget.replace(",", ".")) : null,
        city: city.trim(),
        comment: comment.trim(),
      }),
    onSuccess: ({ id }) => {
      setDoneId(id);
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: () => setError("შეკვეთა ვერ გაიგზავნა. შეამოწმე ველები და სცადე თავიდან."),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("მიუთითე შენი სახელი.");
    if (contact.trim().length < 3)
      return setError("მიუთითე ტელეფონი ან სოციალური ქსელი, რომ დაგიკავშირდეთ.");
    if (!item.trim()) return setError("აღწერე, რა ნივთი გინდა.");
    if (budget.trim() && !(Number(budget.replace(",", ".")) > 0))
      return setError("ბიუჯეტი რიცხვად მიუთითე, მაგალითად 150.");
    setError("");
    submit.mutate();
  };

  if (doneId !== null) {
    return (
      <div className="mt-5 rounded-3xl bg-[var(--accent-soft)] p-6 text-center" role="status">
        <PackageCheck size={36} className="mx-auto text-[var(--accent)]" aria-hidden />
        <h3 className="mt-3 font-serif text-xl font-semibold">მოთხოვნა მიღებულია!</h3>
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
          შენი შეკვეთის ნომერია <strong className="text-[var(--text)]">№{doneId}</strong>.
          ვამოწმებთ ხელმისაწვდომობას პარიზში და მითითებულ კონტაქტზე დაგიკავშირდებით საბოლოო
          ფასით. გადახდა მხოლოდ დადასტურების შემდეგ.
        </p>
        <button
          type="button"
          onClick={() => {
            setDoneId(null);
            setItem("");
            setLink("");
            setSizeColor("");
            setComment("");
          }}
          className="mt-4 rounded-full border border-[var(--accent)] px-5 py-2.5 font-medium text-[var(--accent)]"
        >
          კიდევ ერთი ნივთის შეკვეთა
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ord-name" className={labelCls}>შენი სახელი *</label>
          <input id="ord-name" {...FIELDS.submitOrder.customerName} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" />
        </div>
        <div>
          <label htmlFor="ord-contact" className={labelCls}>ტელეფონი / WhatsApp / Instagram *</label>
          <input id="ord-contact" {...FIELDS.submitOrder.contact} value={contact} onChange={(e) => setContact(e.target.value)} className={inputCls} placeholder="+995 …" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ord-category" className={labelCls}>კატეგორია *</label>
          <select id="ord-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            {ALL_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ord-brand" className={labelCls}>ბრენდი</label>
          <input id="ord-brand" {...FIELDS.submitOrder.brand} value={brand} onChange={(e) => setBrand(e.target.value)} className={inputCls} placeholder="მაგ. Sézane" />
        </div>
      </div>
      <div>
        <label htmlFor="ord-item" className={labelCls}>რა ნივთი გინდა? *</label>
        <textarea id="ord-item" {...FIELDS.submitOrder.item} value={item} onChange={(e) => setItem(e.target.value)} rows={3} className={inputCls} placeholder="მაგ. ტყავის ჩანთა, შავი, საშუალო ზომა" />
      </div>
      <div>
        <label htmlFor="ord-link" className={labelCls}>ბმული მაღაზიის საიტიდან (თუ გაქვს)</label>
        <input id="ord-link" {...FIELDS.submitOrder.link} value={link} onChange={(e) => setLink(e.target.value)} className={inputCls} placeholder="https://…" inputMode="url" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="ord-size" className={labelCls}>ზომა / ფერი</label>
          <input id="ord-size" {...FIELDS.submitOrder.sizeColor} value={sizeColor} onChange={(e) => setSizeColor(e.target.value)} className={inputCls} placeholder="მაგ. 38, შავი" />
        </div>
        <div>
          <label htmlFor="ord-budget" className={labelCls}>ბიუჯეტი (€-მდე)</label>
          <input id="ord-budget" value={budget} onChange={(e) => setBudget(e.target.value)} className={inputCls} placeholder="მაგ. 150" inputMode="decimal" />
        </div>
        <div>
          <label htmlFor="ord-city" className={labelCls}>ქალაქი საქართველოში</label>
          <input id="ord-city" {...FIELDS.submitOrder.city} value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} placeholder="თბილისი" />
        </div>
      </div>
      <div>
        <label htmlFor="ord-comment" className={labelCls}>კომენტარი</label>
        <textarea id="ord-comment" {...FIELDS.submitOrder.comment} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} className={inputCls} />
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--accent)]">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={submit.isPending}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3.5 text-base font-semibold text-[var(--on-accent)] disabled:opacity-60"
      >
        <Send size={18} aria-hidden />
        {submit.isPending ? "იგზავნება…" : "გააგზავნე შეკვეთის მოთხოვნა"}
      </button>
      <p className="text-center text-xs text-[var(--dim)]">
        მოთხოვნის გაგზავნა გადახდას არ ნიშნავს — ჯერ ფასს დაგიდასტურებთ.
      </p>
    </form>
  );
}

function Footer({ settings }: { settings: Site["settings"] }) {
  const wa = settings.whatsapp.replace(/[^\d]/g, "");
  const ig = settings.instagram.trim();
  const tg = settings.telegram.trim();
  const igUrl = ig.startsWith("http") ? ig : ig ? `https://instagram.com/${ig.replace(/^@/, "")}` : "";
  const tgUrl = tg.startsWith("http") ? tg : tg ? `https://t.me/${tg.replace(/^@/, "")}` : "";

  return (
    <footer className="mt-12 border-t border-[var(--border)] px-5 pt-6 text-center">
      <p className="font-serif text-lg font-semibold">{settings.businessName}</p>
      <p className="mt-1 text-sm text-[var(--dim)]">პარიზი → საქართველო · შეკვეთით, წინასწარი გადახდით</p>
      {(wa || igUrl || tgUrl) && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {wa && (
            <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium">
              <MessageCircle size={16} aria-hidden /> WhatsApp
            </a>
          )}
          {igUrl && (
            <a href={igUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium">
              <Instagram size={16} aria-hidden /> Instagram
            </a>
          )}
          {tgUrl && (
            <a href={tgUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium">
              <Send size={16} aria-hidden /> Telegram
            </a>
          )}
        </div>
      )}
    </footer>
  );
}

/* --------------------------------- Orders --------------------------------- */

function Orders() {
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.listOrders({}) });
  const [filter, setFilter] = useState<Status | "all">("all");

  const counts = useMemo(() => {
    const map = new Map<Status, number>();
    for (const o of orders.data?.orders ?? []) map.set(o.status, (map.get(o.status) ?? 0) + 1);
    return map;
  }, [orders.data]);

  if (orders.isPending) return <p className="px-5 py-10 text-[var(--dim)]">იტვირთება…</p>;
  if (orders.error)
    return (
      <div className="px-5 py-10">
        <p>შეკვეთები ვერ ჩაიტვირთა.</p>
        <button type="button" onClick={() => orders.refetch()} className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)]">
          თავიდან ცდა
        </button>
      </div>
    );

  const list = (orders.data?.orders ?? []).filter((o) => filter === "all" || o.status === filter);

  return (
    <main className="px-4 pb-10 pt-5">
      <h1 className="px-1 font-serif text-2xl font-semibold">შეკვეთები</h1>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="ფილტრი სტატუსით">
        <FilterChip label={`ყველა (${orders.data?.orders.length ?? 0})`} active={filter === "all"} onClick={() => setFilter("all")} />
        {STATUSES.filter((s) => (counts.get(s) ?? 0) > 0).map((s) => (
          <FilterChip key={s} label={`${STATUS_LABELS[s]} (${counts.get(s)})`} active={filter === s} onClick={() => setFilter(s)} />
        ))}
      </div>
      {list.length === 0 ? (
        <p className="mt-8 rounded-2xl bg-[var(--surface)] px-5 py-8 text-center text-[var(--dim)]">
          {filter === "all"
            ? "ჯერ შეკვეთები არ არის. გაუზიარე გვერდის ბმული კლიენტებს — მოთხოვნები აქ გამოჩნდება."
            : "ამ სტატუსით შეკვეთა არ არის."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {list.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </ul>
      )}
    </main>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3.5 py-2 text-sm font-medium ${active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface-alt)]"}`}
    >
      {label}
    </button>
  );
}

function OrderCard({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>(order.status);
  const [quote, setQuote] = useState(order.quoteEur?.toString() ?? "");
  const [note, setNote] = useState(order.ownerNote);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["orders"] });
  const save = useMutation({
    mutationFn: () =>
      api.updateOrder({
        id: order.id,
        status,
        quoteEur: quote.trim() ? Number(quote.replace(",", ".")) : null,
        ownerNote: note.trim(),
      }),
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: () => api.deleteOrder({ id: order.id }),
    onSuccess: invalidate,
    onError: () => {},
  });

  const date = new Date(order.createdAt).toLocaleString("ka-GE", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });

  return (
    <li className="rounded-3xl bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          №{order.id} · {order.customerName}
        </h3>
        <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]">
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">{date}</p>
      <dl className="mt-3 space-y-1 text-sm">
        <Row k="კონტაქტი" v={order.contact} />
        <Row k="კატეგორია" v={order.category} />
        {order.brand && <Row k="ბრენდი" v={order.brand} />}
        <Row k="ნივთი" v={order.item} />
        {order.sizeColor && <Row k="ზომა/ფერი" v={order.sizeColor} />}
        {order.budgetEur !== null && <Row k="ბიუჯეტი" v={`${eur(order.budgetEur)}-მდე`} />}
        {order.city && <Row k="ქალაქი" v={order.city} />}
        {order.comment && <Row k="კომენტარი" v={order.comment} />}
        {order.link && (
          <div className="flex gap-2">
            <dt className="shrink-0 text-[var(--dim)]">ბმული:</dt>
            <dd className="min-w-0 break-all">
              <a href={order.link} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                {order.link}
              </a>
            </dd>
          </div>
        )}
      </dl>

      <div className="mt-4 grid gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`status-${order.id}`} className={labelCls}>სტატუსი</label>
          <select id={`status-${order.id}`} value={status} onChange={(e) => { setStatus(e.target.value as Status); setSaved(false); }} className={inputCls}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`quote-${order.id}`} className={labelCls}>საბოლოო ფასი კლიენტისთვის (€)</label>
          <input id={`quote-${order.id}`} value={quote} onChange={(e) => { setQuote(e.target.value); setSaved(false); }} inputMode="decimal" className={inputCls} placeholder="მაგ. 165" />
        </div>
      </div>
      <div className="mt-3">
        <label htmlFor={`note-${order.id}`} className={labelCls}>შენი შენიშვნა (კლიენტი ვერ ხედავს)</label>
        <input id={`note-${order.id}`} {...FIELDS.updateOrder.ownerNote} value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} className={inputCls} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)] disabled:opacity-60"
        >
          {save.isPending ? "ინახება…" : "შენახვა"}
        </button>
        {saved && <span role="status" className="text-sm font-medium text-[var(--gold)]">შენახულია ✓</span>}
        {save.isError && <span role="alert" className="text-sm text-[var(--accent)]">ვერ შეინახა, სცადე თავიდან.</span>}
        <span className="flex-1" />
        {confirmDelete ? (
          <>
            <span className="text-sm">წავშალო?</span>
            <button type="button" onClick={() => remove.mutate()} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]">
              კი, წაშალე
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium">
              არა
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label={`შეკვეთის წაშლა №${order.id}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium"
          >
            <Trash2 size={15} aria-hidden /> წაშლა
          </button>
        )}
      </div>
    </li>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <dt className="shrink-0 text-[var(--dim)]">{k}:</dt>
      <dd className="min-w-0">{v}</dd>
    </div>
  );
}

/* --------------------------------- Concept -------------------------------- */

function Concept({ settings }: { settings: Site["settings"] }) {
  return (
    <main className="px-5 pb-10 pt-5">
      <h1 className="font-serif text-2xl font-semibold">ბიზნესის კონცეფცია</h1>
      <p className="mt-2 leading-relaxed text-[var(--dim)]">
        ეს გვერდი მხოლოდ შენ ხედავ. მოდელი: <strong className="text-[var(--text)]">პირადი მყიდველი (buyer) წინასწარი გადახდით</strong> —
        მარაგს წინასწარ არ ყიდულობ, ფულს არ რისკავ. კლიენტი უკვეთავს, შენ ამოწმებ
        ხელმისაწვდომობას, უგზავნი საბოლოო ფასს, ის იხდის და მხოლოდ ამის შემდეგ ყიდულობ
        ნივთს პარიზში და აგზავნი საქართველოში.
      </p>

      <ConceptBlock title="როგორ შოულობ">
        <p>
          შემოსავალი = მომსახურების საკომისიო (ახლა {settings.commissionPct}%, მინიმუმ{" "}
          {eur(settings.minFeeEur)} — პარამეტრებში შეცვლი) პლუს მიწოდებაზე დამატებული
          თანხა, თუ გინდა. მაგალითად 150 €-იან ჩანთაზე {settings.commissionPct}% არის{" "}
          {eur((150 * settings.commissionPct) / 100)}. შენი უპირატესობა: soldes-ის
          ფასდაკლებები, აუთლეტები (La Vallée Village) და private sale-ები — კლიენტი
          საქართველოს ფასზე იაფად იღებს ორიგინალს, შენ კი სხვაობის ნაწილს იტოვებ.
        </p>
      </ConceptBlock>

      <ConceptBlock title="ნდობა — მთავარი აქტივი">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>ყიდვის შემდეგ კლიენტს გაუგზავნე ქვითრისა და ნივთის ფოტო მაღაზიიდან.</li>
          <li>ფასი ყოველთვის წინასწარ და წერილობით დაადასტურე — დამატებითი ხარჯი მერე არ უნდა გაჩნდეს.</li>
          <li>თუ ნივთი ვერ იყიდე, თანხა იმავე დღეს დააბრუნე და ეს წესი გვერდზე ღიად წერია.</li>
          <li>პირველი კლიენტები ნაცნობებიდან დაიწყე, მერე მათი რეკომენდაციებით გაიზრდები.</li>
        </ul>
      </ConceptBlock>

      <ConceptBlock title="გაშვების ნაბიჯები">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>პარამეტრებში ჩაწერე ბიზნესის სახელი, საკომისიო და WhatsApp/Instagram — კლიენტმა უნდა დაგიკავშირდეს.</li>
          <li>გააკეთე Instagram და TikTok გვერდი: ყოველდღე 1–2 ვიდეო/ფოტო პარიზის მაღაზიებიდან ფასებით („ეს ჩანთა soldes-ზე X €, შეკვეთით შენთან Y €“).</li>
          <li>ფასდაკლებების სეზონზე (soldes იანვარში და ივნის–ივლისში, Black Friday ნოემბერში) წინასწარ გამოაცხადე შეკვეთების მიღება.</li>
          <li>მიწოდების გზა წინასწარ გაარკვიე: საფოსტო/საკურიერო კომპანია პარიზიდან თბილისში, კგ-ის ფასი და ვადა — მერე პარამეტრებში ჩაწერე.</li>
          <li>ყოველი შეკვეთა ამ გვერდზე მართე სტატუსებით: ახალი → ფასი გაგზავნილია → გადახდილია → ნაყიდია → გამოგზავნილია → ჩაბარებულია.</li>
        </ol>
      </ConceptBlock>

      <ConceptBlock title="რისკები და წესები შენთვის">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>არასოდეს იყიდო ნივთი გადახდამდე — ეს მოდელის მთავარი წესია.</li>
          <li>ზომა/ფერი კლიენტთან წერილობით დაადასტურე ყიდვამდე.</li>
          <li>ძვირიან ნივთებზე წინასწარ შეამოწმე, მაღაზიას ლიმიტი ხომ არ აქვს (ზოგი ბრენდი ერთ ადამიანზე რაოდენობას ზღუდავს).</li>
          <li>გადასახადები და სტატუსი საფრანგეთში ცალკე გასარკვევია, როცა გაყიდვები რეგულარული გახდება.</li>
        </ul>
      </ConceptBlock>
    </main>
  );
}

function ConceptBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 rounded-3xl bg-[var(--surface)] p-5">
      <h2 className="font-serif text-xl font-semibold">{title}</h2>
      <div className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{children}</div>
    </section>
  );
}

/* -------------------------------- Settings -------------------------------- */

function SettingsForm({ settings }: { settings: Site["settings"] }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    businessName: settings.businessName,
    tagline: settings.tagline,
    commissionPct: settings.commissionPct.toString(),
    minFeeEur: settings.minFeeEur.toString(),
    whatsapp: settings.whatsapp,
    instagram: settings.instagram,
    telegram: settings.telegram,
    deliveryNote: settings.deliveryNote,
    paymentNote: settings.paymentNote,
  });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setSaved(false);
  };

  const save = useMutation({
    mutationFn: () =>
      api.updateSettings({
        businessName: form.businessName.trim(),
        tagline: form.tagline.trim(),
        commissionPct: Number(form.commissionPct.replace(",", ".")),
        minFeeEur: Number(form.minFeeEur.replace(",", ".")),
        whatsapp: form.whatsapp.trim(),
        instagram: form.instagram.trim(),
        telegram: form.telegram.trim(),
        deliveryNote: form.deliveryNote.trim(),
        paymentNote: form.paymentNote.trim(),
      }),
    onSuccess: () => {
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["site"] });
    },
    onError: () => setError("ვერ შეინახა. შეამოწმე ველები და სცადე თავიდან."),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim()) return setError("მიუთითე ბიზნესის სახელი.");
    const pct = Number(form.commissionPct.replace(",", "."));
    const fee = Number(form.minFeeEur.replace(",", "."));
    if (!(pct >= 0 && pct <= 100)) return setError("საკომისიო 0-დან 100%-მდე უნდა იყოს.");
    if (!(fee >= 0)) return setError("მინიმალური საკომისიო რიცხვად მიუთითე.");
    setError("");
    save.mutate();
  };

  return (
    <main className="px-5 pb-10 pt-5">
      <h1 className="font-serif text-2xl font-semibold">პარამეტრები</h1>
      <p className="mt-2 text-sm text-[var(--dim)]">
        ეს ყველაფერი კლიენტის გვერდზე ჩანს. შეცვალე, როცა სახელს, ფასს ან კონტაქტებს
        გადაწყვეტ.
      </p>
      <form onSubmit={onSubmit} className="mt-5 space-y-4" noValidate>
        <div>
          <label htmlFor="set-name" className={labelCls}>ბიზნესის სახელი *</label>
          <input id="set-name" {...FIELDS.updateSettings.businessName} value={form.businessName} onChange={set("businessName")} className={inputCls} />
        </div>
        <div>
          <label htmlFor="set-tagline" className={labelCls}>სლოგანი მთავარ ფოტოზე</label>
          <input id="set-tagline" {...FIELDS.updateSettings.tagline} value={form.tagline} onChange={set("tagline")} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-pct" className={labelCls}>საკომისიო (%)</label>
            <input id="set-pct" value={form.commissionPct} onChange={set("commissionPct")} inputMode="decimal" className={inputCls} />
          </div>
          <div>
            <label htmlFor="set-fee" className={labelCls}>მინიმალური საკომისიო (€)</label>
            <input id="set-fee" value={form.minFeeEur} onChange={set("minFeeEur")} inputMode="decimal" className={inputCls} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="set-wa" className={labelCls}>WhatsApp ნომერი</label>
            <input id="set-wa" {...FIELDS.updateSettings.whatsapp} value={form.whatsapp} onChange={set("whatsapp")} className={inputCls} placeholder="+33 …" />
          </div>
          <div>
            <label htmlFor="set-ig" className={labelCls}>Instagram</label>
            <input id="set-ig" {...FIELDS.updateSettings.instagram} value={form.instagram} onChange={set("instagram")} className={inputCls} placeholder="@paris.buyer" />
          </div>
          <div>
            <label htmlFor="set-tg" className={labelCls}>Telegram</label>
            <input id="set-tg" {...FIELDS.updateSettings.telegram} value={form.telegram} onChange={set("telegram")} className={inputCls} placeholder="@parisbuyer" />
          </div>
        </div>
        <div>
          <label htmlFor="set-payment" className={labelCls}>გადახდის წესი (კლიენტისთვის)</label>
          <textarea id="set-payment" {...FIELDS.updateSettings.paymentNote} value={form.paymentNote} onChange={set("paymentNote")} rows={3} className={inputCls} />
        </div>
        <div>
          <label htmlFor="set-delivery" className={labelCls}>მიწოდების ვადა (კლიენტისთვის)</label>
          <textarea id="set-delivery" {...FIELDS.updateSettings.deliveryNote} value={form.deliveryNote} onChange={set("deliveryNote")} rows={3} className={inputCls} />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--accent)]">
            {error}
          </p>
        )}
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending} className="rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-[var(--on-accent)] disabled:opacity-60">
            {save.isPending ? "ინახება…" : "შენახვა"}
          </button>
          {saved && <span role="status" className="font-medium text-[var(--gold)]">შენახულია ✓</span>}
        </div>
      </form>
    </main>
  );
}
