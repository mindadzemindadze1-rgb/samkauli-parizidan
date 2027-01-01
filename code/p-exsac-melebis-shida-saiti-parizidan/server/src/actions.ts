import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import * as schema from "./schema";
import { STORE_SEED } from "./stores-data";

export const CATEGORIES = ["heels", "boots", "low", "sport", "open", "ballet", "other"] as const;
const categorySchema = z.enum(CATEGORIES);

const productOut = z.object({
  id: z.number(),
  modelNo: z.number(),
  url: z.string(),
  name: z.string(),
  brand: z.string(),
  store: z.string(),
  category: z.string(),
  priceEur: z.number(),
  oldPriceEur: z.number().nullable(),
  discountPct: z.number().nullable(),
  image: z.string().nullable(),
  hasImageUrl: z.boolean(),
  color: z.string(),
  colorGroup: z.string(),
  colorLabel: z.string(),
  sizes: z.string(),
  heelCm: z.number().nullable(),
  status: z.string(),
  statusCheckedAt: z.string().nullable(),
  checkedAt: z.string(),
});

// Heel height (ქუსლის სიგრძე/სიმაღლე) only when the store states it in the
// model name, e.g. "Bottines à talon 6 cm", "Talon : 8,5 cm". Never guessed
// from the category; unknown stays null and sorts last.
function parseHeelCm(name: string): number | null {
  const patterns = [
    /talons?\b[^0-9]{0,24}?(\d+(?:[.,]\d+)?)\s*cm\b/i,
    /(\d+(?:[.,]\d+)?)\s*cm\b[^a-zà-ÿ]{0,12}?talons?\b/i,
    /hauteur(?:\s+du)?\s+talon[^0-9]{0,16}?(\d+(?:[.,]\d+)?)\s*cm\b/i,
  ];
  for (const re of patterns) {
    const m = name.match(re);
    if (m?.[1]) {
      const v = parseFloat(m[1].replace(",", "."));
      if (v >= 0.5 && v <= 20) return v;
    }
  }
  const mm = name.match(/talons?\b[^0-9]{0,24}?(\d{2,3})\s*mm\b/i);
  if (mm?.[1]) {
    const v = parseInt(mm[1]) / 10;
    if (v >= 0.5 && v <= 20) return v;
  }
  return null;
}

// Shoe colours as the stores write them (French/English free text in the
// color field, sometimes only in the model name) grouped into the colour
// families Natia sorts/filters by. Order is the sort order: neutrals
// first, then the spectrum, metallic/multicolour, unknown last. A colour
// is only ever read from what the store stated — never guessed from the
// photo; no stated colour means "unknown".
const COLOR_GROUPS: { key: string; label: string; words: string[] }[] = [
  { key: "black", label: "შავი", words: ["noir", "noirs", "black", "nero", "schwarz", "negro", "შავი"] },
  { key: "white", label: "თეთრი", words: ["blanc", "blancs", "blanche", "white", "ivoire", "ivory", "bianco", "weiss", "blanco", "cream", "pearl", "perle", "თეთრი"] },
  {
    key: "beige",
    label: "ბეჟი / ნიუდი",
    words: ["beige", "nude", "camel", "taupe", "ecru", "creme", "sable", "chair", "tan", "naturel", "stone", "greige", "sand", "sable", "wheat", "latte", "mink", "honey", "amber", "ambre", "ბეჟი"],
  },
  {
    key: "brown",
    label: "ყავისფერი",
    words: ["marron", "brun", "brune", "brown", "chocolat", "cognac", "fauve", "havane", "acajou", "cafe", "espresso", "chestnut", "tabac", "caramel", "marrone", "braun", "chocolate", "coffee", "mocha", "walnut", "mahogany", "whiskey", "cinnamon", "ყავისფერი"],
  },
  {
    key: "grey",
    label: "ნაცრისფერი",
    words: ["gris", "grey", "gray", "anthracite", "ardoise", "graphite", "charcoal", "souris", "grigio", "grau", "slate", "ნაცრისფერი"],
  },
  {
    key: "red",
    label: "წითელი",
    words: ["rouge", "red", "bordeaux", "burgundy", "grenat", "cerise", "brique", "rubis", "carmin", "vermillon", "wine", "vin", "rosso", "rot", "cherry", "cerise", "maroon", "oxblood", "scarlet", "crimson", "ruby", "garnet", "barolo", "nebbiolo", "brick", "tomato", "berry", "raspberry", "წითელი"],
  },
  {
    key: "pink",
    label: "ვარდისფერი",
    words: ["rose", "pink", "fuchsia", "magenta", "corail", "saumon", "salmon", "poudre", "blush", "framboise", "rosa", "peach", "peche", "ვარდისფერი"],
  },
  {
    key: "orange",
    label: "ნარინჯისფერი",
    words: ["orange", "mandarine", "abricot", "apricot", "terracotta", "rouille", "rust", "coral", "ნარინჯისფერი"],
  },
  {
    key: "yellow",
    label: "ყვითელი",
    words: ["jaune", "yellow", "moutarde", "mustard", "citron", "lemon", "ocre", "ochre", "safran", "mais", "giallo", "gelb", "ყვითელი"],
  },
  {
    key: "green",
    label: "მწვანე",
    words: ["vert", "verte", "green", "kaki", "khaki", "olive", "emeraude", "menthe", "mint", "sauge", "sage", "foret", "pomme", "verde", "grun", "teal", "მწვანე"],
  },
  {
    key: "blue",
    label: "ლურჯი",
    words: ["bleu", "blue", "marine", "navy", "denim", "turquoise", "ciel", "azure", "azur", "cobalt", "indigo", "petrole", "jean", "blu", "blau", "aqua", "ლურჯი"],
  },
  {
    key: "purple",
    label: "იისფერი",
    words: ["violet", "violette", "purple", "mauve", "prune", "lilas", "lilac", "aubergine", "lavande", "lavender", "parme", "plum", "eggplant", "იისფერი"],
  },
  {
    key: "metallic",
    label: "მეტალიკი",
    words: ["dore", "gold", "golden", "argent", "argente", "silver", "metallise", "metallic", "bronze", "cuivre", "copper", "champagne", "platine", "pewter", "gunmetal", "ოქროსფერი", "ვერცხლისფერი"],
  },
  {
    key: "multicolor",
    label: "მრავალფერიანი",
    words: ["multicolore", "multicolor", "imprime", "leopard", "python", "serpent", "snake", "animal", "fleuri", "floral", "raye", "striped", "carreaux", "checked", "pois", "zebra", "zebre", "camouflage", "camo", "ecossais", "tartan", "vichy"],
  },
  { key: "unknown", label: "ფერი არ წერია", words: [] },
];

const COLOR_ORDER = new Map(COLOR_GROUPS.map((g, i) => [g.key, i]));
const COLOR_LABEL = new Map(COLOR_GROUPS.map((g) => [g.key, g.label]));
const COLOR_WORD_GROUP = new Map<string, string>();
for (const g of COLOR_GROUPS) for (const w of g.words) COLOR_WORD_GROUP.set(w, g.key);

function colorTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9\u10a0-\u10ff]+/)
    .filter(Boolean);
}

function groupsIn(text: string, allowOrGold: boolean): Set<string> {
  const found = new Set<string>();
  for (const t of colorTokens(text)) {
    // French "or" = gold, but only trusted in the colour field itself.
    if (t === "or") {
      if (allowOrGold) found.add("metallic");
      continue;
    }
    const g = COLOR_WORD_GROUP.get(t);
    if (g) found.add(g);
  }
  return found;
}

function resolveColorGroup(found: Set<string>): string | null {
  if (found.size === 0) return null;
  if (found.has("multicolor")) return "multicolor";
  if (found.size === 1) return [...found][0] ?? null;
  // "Beige doré" / "Rose Gold" is a metallic shoe, not two colours.
  if (found.has("metallic") && found.size === 2) return "metallic";
  // Two stated colours (noir/blanc etc.) = multicolour.
  return "multicolor";
}

function colorGroupOf(color: string, name: string): string {
  // A red sole ("semelle rouge", Louboutin-style) does not make a red shoe.
  const stripSole = (t: string) => t.replace(/semelles?\s+rouges?/gi, " ");
  return (
    resolveColorGroup(groupsIn(stripSole(color), true)) ??
    resolveColorGroup(groupsIn(stripSole(name), false)) ??
    "unknown"
  );
}

// ---------------------------------------------------------------------------
// Photo colour recognition. The stated colour is sometimes wrong for the
// photo actually saved (black shoe filed as "Rouge", a different variant's
// photo, dark bordeaux that reads as black), which mixed the colour
// filters. So the dominant colours are also measured from the photo
// pixels: a 72px PNG copy is fetched through the image proxy, the studio
// background is flood-filled away from the borders, and the remaining
// pixels are classified into the same colour groups. The effective group
// combines both signals (see effectiveColorGroup): a confident photo
// colour wins, lifestyle props (skin, jeans, beige walls) do not.
// ---------------------------------------------------------------------------

type ColorShares = Record<string, number>;

function classifyPixel(r: number, g: number, b: number): string {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const v = mx / 255;
  const s = mx === 0 ? 0 : (mx - mn) / mx;
  let hue = 0;
  if (mx !== mn) {
    const d = mx - mn;
    if (mx === r) hue = (60 * (((g - b) / d) % 6) + 360) % 360;
    else if (mx === g) hue = 60 * ((b - r) / d + 2);
    else hue = 60 * ((r - g) / d + 4);
  }
  // Strong channel dominance catches dark bordeaux / navy that plain
  // saturation thresholds read as black or grey.
  if (mx === r && s >= 0.3 && r - Math.max(g, b) >= 14 && r >= Math.max(g, b) * 1.22 && (hue >= 332 || hue <= 10)) {
    return v > 0.8 && s < 0.55 ? "pink" : "red";
  }
  if (mx === b && s >= 0.25 && b - Math.max(r, g) >= 14 && b >= Math.max(r, g) * 1.18 && hue >= 190 && hue <= 275) {
    return "blue";
  }
  if (s >= 0.34 && v >= 0.09) {
    if (hue < 12 || hue >= 345) return v > 0.78 && s < 0.6 ? "pink" : "red";
    if (hue < 42) {
      // Camel/cognac/wheat are warm browns and beiges, not orange; true
      // orange is strongly saturated and bright.
      if (hue >= 30) return v > 0.62 && s < 0.58 ? "beige" : "brown";
      return v < 0.55 || s < 0.5 ? "brown" : "orange";
    }
    if (hue < 72) return "yellow";
    if (hue < 168) return "green";
    if (hue < 262) return "blue";
    if (hue < 322) return "purple";
    return "pink";
  }
  if (s >= 0.17 && v >= 0.13) {
    if (hue < 12 || hue >= 345) return v > 0.64 ? "pink" : "red";
    if (hue < 48) return v > 0.64 ? "beige" : "brown";
    if (hue < 72) return v > 0.48 ? "yellow" : "brown";
    if (hue < 168) return "green";
    if (hue < 262) return "blue";
    if (hue < 322) return "purple";
    return "pink";
  }
  if (hue >= 18 && hue <= 55 && s >= 0.08 && v > 0.55) return "beige";
  if (v < 0.2) return "black";
  if (v > 0.87) return "white";
  if (v < 0.36) return s < 0.13 ? "black" : "grey";
  return "grey";
}

// Minimal PNG decoder (8-bit, colour types 0/2/3/4/6) for the small proxy
// copy; returns RGBA pixels or null. Inflate uses the web-standard
// DecompressionStream, available in the action runtime.
async function decodePng(
  bytes: Uint8Array,
): Promise<{ w: number; h: number; rgba: Uint8Array } | null> {
  try {
    if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
    let w = 0;
    let h = 0;
    let bitDepth = 0;
    let colorType = 0;
    let palette: Uint8Array | null = null;
    const idat: Uint8Array[] = [];
    let o = 8;
    const u32 = (p: number) =>
      ((bytes[p] ?? 0) << 24) | ((bytes[p + 1] ?? 0) << 16) | ((bytes[p + 2] ?? 0) << 8) | (bytes[p + 3] ?? 0);
    while (o + 8 <= bytes.length) {
      const len = u32(o);
      const type = String.fromCharCode(bytes[o + 4] ?? 0, bytes[o + 5] ?? 0, bytes[o + 6] ?? 0, bytes[o + 7] ?? 0);
      const data = bytes.subarray(o + 8, o + 8 + len);
      if (type === "IHDR") {
        w = u32(o + 8);
        h = u32(o + 12);
        bitDepth = bytes[o + 16] ?? 0;
        colorType = bytes[o + 17] ?? 0;
      } else if (type === "PLTE") palette = data;
      else if (type === "IDAT") idat.push(data);
      else if (type === "IEND") break;
      o += 12 + len;
    }
    if (!w || !h || w > 512 || h > 512 || bitDepth !== 8 || idat.length === 0) return null;
    const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
    if (!channels) return null;
    const compressed = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
    let off = 0;
    for (const c of idat) {
      compressed.set(c, off);
      off += c.length;
    }
    const stream = new Blob([compressed.buffer as ArrayBuffer])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const stride = w * channels;
    if (raw.length < h * (stride + 1)) return null;
    const px = new Uint8Array(h * stride);
    for (let y = 0; y < h; y++) {
      const filter = raw[y * (stride + 1)] ?? 0;
      const rowIn = y * (stride + 1) + 1;
      const rowOut = y * stride;
      for (let x = 0; x < stride; x++) {
        const a = x >= channels ? (px[rowOut + x - channels] ?? 0) : 0;
        const b = y > 0 ? (px[rowOut - stride + x] ?? 0) : 0;
        const c = x >= channels && y > 0 ? (px[rowOut - stride + x - channels] ?? 0) : 0;
        let v = raw[rowIn + x] ?? 0;
        if (filter === 1) v = (v + a) & 0xff;
        else if (filter === 2) v = (v + b) & 0xff;
        else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
        }
        px[rowOut + x] = v;
      }
    }
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const src = i * channels;
      const dst = i * 4;
      if (colorType === 6) rgba.set(px.subarray(src, src + 4), dst);
      else if (colorType === 2) {
        rgba.set(px.subarray(src, src + 3), dst);
        rgba[dst + 3] = 255;
      } else if (colorType === 3 && palette) {
        const pi = (px[src] ?? 0) * 3;
        rgba[dst] = palette[pi] ?? 0;
        rgba[dst + 1] = palette[pi + 1] ?? 0;
        rgba[dst + 2] = palette[pi + 2] ?? 0;
        rgba[dst + 3] = 255;
      } else if (colorType === 4) {
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = px[src] ?? 0;
        rgba[dst + 3] = px[src + 1] ?? 255;
      } else {
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = px[src] ?? 0;
        rgba[dst + 3] = 255;
      }
    }
    return { w, h, rgba };
  } catch {
    return null;
  }
}

// Dominant colour shares of the shoe in the photo: studio background is
// flood-filled from the borders through neutral/bg-like pixels, centre
// pixels weigh more (legs and props sit at the edges).
function photoColorShares(img: { w: number; h: number; rgba: Uint8Array }): ColorShares | null {
  const { w, h, rgba } = img;
  const at = (i: number) => [rgba[i * 4] ?? 0, rgba[i * 4 + 1] ?? 0, rgba[i * 4 + 2] ?? 0, rgba[i * 4 + 3] ?? 255] as const;
  const borderCounts = new Map<string, { n: number; rgb: [number, number, number] }>();
  const borderIdx: number[] = [];
  for (let x = 0; x < w; x++) borderIdx.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) borderIdx.push(y * w, y * w + w - 1);
  for (const i of borderIdx) {
    const [r, g, b] = at(i);
    const key = `${r},${g},${b}`;
    const e = borderCounts.get(key) ?? { n: 0, rgb: [r, g, b] as [number, number, number] };
    e.n += 1;
    borderCounts.set(key, e);
  }
  const bg = [...borderCounts.values()].sort((a, b) => b.n - a.n)[0]?.rgb ?? [255, 255, 255];
  const bgLike = (i: number): boolean => {
    const [r, g, b, a] = at(i);
    if (a < 128) return true;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const s = mx === 0 ? 0 : (mx - mn) / mx;
    const v = mx / 255;
    const d = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
    return (d < 46 && s < 0.22) || (s < 0.15 && v > 0.52);
  };
  const removed = new Uint8Array(w * h);
  const queue = [...borderIdx];
  while (queue.length > 0) {
    const i = queue.pop() ?? -1;
    if (i < 0 || removed[i] || !bgLike(i)) continue;
    removed[i] = 1;
    const x = i % w;
    const y = Math.floor(i / w);
    if (x > 0) queue.push(i - 1);
    if (x < w - 1) queue.push(i + 1);
    if (y > 0) queue.push(i - w);
    if (y < h - 1) queue.push(i + w);
  }
  const counts = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < w * h; i++) {
    if (removed[i]) continue;
    const [r, g, b, a] = at(i);
    if (a < 128) continue;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx / 255 > 0.95 && (mx === 0 ? 0 : (mx - mn) / mx) < 0.08) continue;
    const dx = (i % w) / w - 0.5;
    const dy = Math.floor(i / w) / h - 0.56;
    const weight = 0.45 + 0.55 * Math.max(0, 1 - (dx * dx + dy * dy) / 0.18);
    const group = classifyPixel(r, g, b);
    counts.set(group, (counts.get(group) ?? 0) + weight);
    total += weight;
  }
  if (total < 25) return null;
  const shares: ColorShares = {};
  for (const [group, n] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    shares[group] = Math.round((n / total) * 1000) / 1000;
  }
  return shares;
}

async function analyzePhotoColor(imageUrl: string): Promise<ColorShares | null> {
  const base = normalizeImageUrl(stripThumbnailParams(imageUrl));
  if (!isSafePublicHttps(base)) return null;
  const proxy = `https://images.weserv.nl/?url=${encodeURIComponent(base)}&w=72&h=72&fit=inside&output=png`;
  try {
    const res = await fetch(proxy, {
      headers: { "User-Agent": BROWSER_UA, Accept: "image/png,*/*;q=0.5" },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const img = await decodePng(new Uint8Array(await res.arrayBuffer()));
    return img ? photoColorShares(img) : null;
  } catch {
    return null;
  }
}

// Combine the store-stated colour with the measured photo colours. Tuned
// on the live catalog (red set checked by eye): confident photo colour
// wins so filters stay pure, but skin/jeans/wall colours in lifestyle
// photos and background remnants never override a stated colour that is
// visibly present; metallic and patterned shoes keep the stated colour
// because pixels cannot tell gold from tan or leopard from brown.
function effectiveColorGroup(color: string, name: string, sharesJson: string): string {
  const text = colorGroupOf(color, name);
  if (!sharesJson || sharesJson === "{}") return text;
  let shares: ColorShares;
  try {
    shares = JSON.parse(sharesJson) as ColorShares;
  } catch {
    return text;
  }
  const ranked = Object.entries(shares).sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  if (!top) return text;
  const [topGroup, s1] = top;
  const s2 = ranked[1]?.[1] ?? 0;
  if (text === "metallic" || text === "multicolor") return text;
  if (topGroup === text) return text;
  const textShare = shares[text] ?? 0;
  const propLike = topGroup === "orange" || topGroup === "beige" || topGroup === "blue";
  // Neighbouring families (cognac brown vs red, ivoire vs beige, olive
  // vs brown, prune vs black): the store's naming wins when that colour
  // is visibly present, so browns do not flood the red filter.
  const neighbours: Record<string, string[]> = {
    brown: ["red", "orange", "beige"],
    red: ["brown", "pink", "orange"],
    beige: ["brown", "white", "pink"],
    white: ["beige", "grey"],
    pink: ["red", "beige"],
    orange: ["brown", "red"],
    green: ["brown", "grey", "blue"],
    blue: ["purple", "green", "grey"],
    purple: ["blue", "black", "brown"],
    grey: ["white", "blue", "green"],
    black: ["grey", "purple"],
    yellow: ["beige", "orange", "green"],
  };
  if ((neighbours[text] ?? []).includes(topGroup) && textShare >= 0.08) return text;
  if (s1 >= 0.45 && s1 >= 1.6 * s2) {
    if (propLike && text !== "unknown" && textShare >= 0.04) return text;
    if (topGroup === "white" && text !== "unknown" && textShare >= 0.1) return text;
    return topGroup;
  }
  // Near-black bordeaux/brown that reads as a black shoe belongs with black.
  if (topGroup === "black" && s1 >= 0.4 && text !== "unknown" && s1 > 2.2 * textShare) return "black";
  if (text !== "unknown" && textShare >= 0.16) return text;
  if ((propLike || topGroup === "grey" || topGroup === "white") && text !== "unknown" && textShare >= 0.05) {
    return text;
  }
  if (s1 >= 0.34) return topGroup;
  if (text !== "unknown") return text;
  return s1 >= 0.25 ? topGroup : "unknown";
}

// ---------------------------------------------------------------------------
// Per-model monitoring: re-read the store product page and extract the
// current EUR price and availability from structured data (JSON-LD
// offers / product meta tags). Only confident signals change anything:
// 404/410 or explicit OutOfStock/SoldOut/Discontinued marks the model
// gone; a parsed price updates price/discount; a blocked or unreadable
// page leaves the model untouched (status "unknown", retried next cycle).
// ---------------------------------------------------------------------------

type PageCheck = {
  outcome: "active" | "gone" | "unknown";
  priceEur: number | null;
  note: string;
};

function parsePriceValue(raw: string): number | null {
  const v = parseFloat(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(v) && v > 0 && v < 100000 ? Math.round(v * 100) / 100 : null;
}

async function checkProductPage(url: string, currentPriceEur: number): Promise<PageCheck> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(9000),
    });
  } catch {
    return { outcome: "unknown", priceEur: null, note: "გვერდი ვერ ჩაიტვირთა" };
  }
  if (res.status === 404 || res.status === 410) {
    return { outcome: "gone", priceEur: null, note: "გვერდი მაღაზიიდან წაშლილია" };
  }
  if (!res.ok) {
    return { outcome: "unknown", priceEur: null, note: `მაღაზიამ შემოწმება დაბლოკა (${res.status})` };
  }
  if (res.url && !isSafePublicHttps(res.url)) {
    return { outcome: "unknown", priceEur: null, note: "გადამისამართება ვერ შემოწმდა" };
  }
  let html: string;
  try {
    html = (await res.text()).slice(0, 1500000);
  } catch {
    return { outcome: "unknown", priceEur: null, note: "გვერდი ვერ წაიკითხა" };
  }
  // Availability from structured data is the strongest signal, but
  // variant-level offers list every size: gone only when no variant is
  // in stock.
  const availabilities = [...html.matchAll(/"availability"\s*:\s*"([^"]+)"/gi)].map((m) => m[1] ?? "");
  const inStock = availabilities.some((a) => /InStock|LimitedAvailability|PreOrder/i.test(a));
  if (
    availabilities.length > 0 &&
    !inStock &&
    availabilities.every((a) => /OutOfStock|SoldOut|Discontinued/i.test(a))
  ) {
    return { outcome: "gone", priceEur: null, note: "მაღაზიაში ამოწურულია" };
  }
  // Price: product meta tags first (usually the display price), then
  // the JSON-LD offers block, then any price field. Currency must not
  // contradict EUR when stated, and the value must be sane against the
  // known price (Shopify variant JSON carries cents: 47500 = 475.00).
  let price: number | null = null;
  const meta =
    html.match(/<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount)["']/i)?.[1] ??
    "";
  price = meta ? parsePriceValue(meta) : null;
  const currency = html.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/i)?.[1] ?? "";
  if (price === null && (!currency || currency === "EUR")) {
    const offersAt = html.search(/"offers"\s*:/i);
    const segment = offersAt >= 0 ? html.slice(offersAt, offersAt + 4000) : html;
    const found =
      segment.match(/"price"\s*:\s*"?([0-9]+(?:[.,][0-9]{1,2})?)"?/i)?.[1] ??
      html.match(/"price"\s*:\s*"?([0-9]+(?:[.,][0-9]{1,2})?)"?/i)?.[1] ??
      "";
    price = found ? parsePriceValue(found) : null;
  }
  if (price !== null && currentPriceEur > 0) {
    if (price > currentPriceEur * 20) {
      const asCents = price / 100;
      price = asCents >= currentPriceEur * 0.2 && asCents <= currentPriceEur * 5 ? asCents : null;
    } else if (price < currentPriceEur / 20) {
      price = null;
    }
  }
  if (price !== null || inStock) {
    return { outcome: "active", priceEur: price, note: "" };
  }
  // No structured price/stock: explicit sold-out wording with no price
  // anywhere is treated as gone; anything else stays unknown.
  const lower = html.toLowerCase();
  const soldOutPhrases = [
    "rupture de stock",
    "article épuisé",
    "produit épuisé",
    "ce produit n'est plus disponible",
    "article indisponible",
    "sold out",
    "out of stock",
  ];
  if (soldOutPhrases.some((phrase) => lower.includes(phrase))) {
    return { outcome: "gone", priceEur: null, note: "მაღაზიაში ამოწურულია" };
  }
  return { outcome: "unknown", priceEur: null, note: "ფასი გვერდზე ვერ მოიძებნა" };
}

const storeOut = z.object({
  name: z.string(),
  type: z.string(),
  brands: z.string(),
  address: z.string(),
  website: z.string(),
  notes: z.string(),
  checkedAt: z.string().nullable(),
  checkNote: z.string(),
  productCount: z.number(),
  siteTotal: z.number().nullable(),
});

async function ensureSeeded(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.stores.id }).from(schema.stores).limit(1);
  if (existing.length === 0) {
    await db.insert(schema.stores).values(
      STORE_SEED.map((s) => ({
        name: s.name,
        type: s.type,
        brands: s.brands,
        address: s.address,
        website: s.website,
        notes: s.notes,
      })),
    );
  }
}

// Permanent sequential model numbers (#1, #2, ...): backfill any row
// that has none (arrival order), continuing after the highest number
// ever assigned. Numbers are never changed or reused.
async function assignMissingModelNumbers(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const missing = await db
    .select({ id: schema.products.id })
    .from(schema.products)
    .where(isNull(schema.products.modelNo))
    .orderBy(asc(schema.products.id));
  if (missing.length === 0) return;
  const rows = await db
    .select({ max: sql<number>`COALESCE(MAX(${schema.products.modelNo}), 0)` })
    .from(schema.products);
  let next = (rows[0]?.max ?? 0) + 1;
  for (const row of missing) {
    await db
      .update(schema.products)
      .set({ modelNo: next })
      .where(eq(schema.products.id, row.id));
    next += 1;
  }
}

async function setMeta(ctx: Ctx, key: string, value: string) {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.catalogMeta)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.catalogMeta.key, set: { value } });
}

async function getMeta(ctx: Ctx, key: string): Promise<string | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.catalogMeta).where(eq(schema.catalogMeta.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

function hashKey(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}

// Write gate. A present viewer must be the owner (the owner's own Muse,
// including schedules, also reports isOwner). Peers, guests and a
// connection's Muse (delegate with isOwner false) are rejected. No viewer
// at all is the platform's trusted channel for tasks this Space itself
// started (ctx.agent.spawnTask callbacks) — signed-out guests cannot call
// actions, and Can View blocks writes at the platform level.
function assertCanWrite(ctx: Ctx) {
  const viewer = ctx.viewer;
  if (!viewer) return;
  // Work the owner's Muse does for a connection is not the owner's.
  if ("onBehalfOf" in viewer && viewer.onBehalfOf) {
    throw new Error("ეს მოქმედება მხოლოდ მფლობელს შეუძლია.");
  }
  if (viewer.isOwner) return;
  throw new Error("ეს მოქმედება მხოლოდ მფლობელს შეუძლია.");
}

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

type Sniffed = { ext: string; contentType: string };

function sniffImage(bytes: Uint8Array): Sniffed | null {
  if (bytes.length < 12) return null;
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", contentType: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { ext: "png", contentType: "image/png" };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38)
    return { ext: "gif", contentType: "image/gif" };
  if (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  )
    return { ext: "webp", contentType: "image/webp" };
  return null;
}

// Pixel dimensions from the file header (JPEG SOF / PNG IHDR / WebP
// VP8|VP8L|VP8X / GIF), without decoding the whole image.
function imageDimensions(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24) return null;
  const u16be = (o: number) => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
  const u16le = (o: number) => (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
  const u32be = (o: number) =>
    ((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0);
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50) return { w: u32be(16), h: u32be(20) };
  // GIF
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { w: u16le(6), h: u16le(8) };
  // WebP
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const tag = String.fromCharCode(b[12] ?? 0, b[13] ?? 0, b[14] ?? 0, b[15] ?? 0);
    if (tag === "VP8X") {
      const w = 1 + ((b[24] ?? 0) | ((b[25] ?? 0) << 8) | ((b[26] ?? 0) << 16));
      const h = 1 + ((b[27] ?? 0) | ((b[28] ?? 0) << 8) | ((b[29] ?? 0) << 16));
      return { w, h };
    }
    if (tag === "VP8L") {
      const bits =
        (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (tag === "VP8 ") return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
    return null;
  }
  // JPEG: walk segments to a Start-Of-Frame marker.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) return null;
      const marker = b[o + 1] ?? 0;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { w: u16be(o + 7), h: u16be(o + 5) };
      }
      const len = u16be(o + 2);
      if (len < 2) return null;
      o += 2 + len;
    }
  }
  return null;
}

// Every stored photo must be a clean, bounded image: the public-link
// image content check failed on the old mix (26 MP Shopify originals,
// 1.6 MB PNG screenshots, 64 px thumbnails, EXIF/XMP-laden WebPs,
// orphaned blobs). Normalized photos live under products/n/ as
// ≤800 px JPEGs re-encoded by the image proxy (metadata stripped);
// direct downloads are accepted only inside the same bounds.
const MAX_IMAGE_SIDE = 1600;
const MAX_IMAGE_BYTES = 900_000;
const MIN_IMAGE_SIDE = 150;

function boundedImage(bytes: Uint8Array): Sniffed | null {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const sniffed = sniffImage(bytes);
  if (!sniffed) return null;
  const dims = imageDimensions(bytes);
  if (!dims || dims.w <= 0 || dims.h <= 0) return null;
  if (Math.max(dims.w, dims.h) > MAX_IMAGE_SIDE) return null;
  if (Math.min(dims.w, dims.h) < MIN_IMAGE_SIDE) return null;
  return sniffed;
}

function normalizeImageUrl(raw: string): string {
  let u = raw.trim().replace(/&amp;/g, "&").replace(/\\\//g, "/");
  if (u.startsWith("//")) u = `https:${u}`;
  if (u.startsWith("http://")) u = `https://${u.slice("http://".length)}`;
  return u;
}

function isSafePublicHttps(u: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return !(
    host === "localhost" ||
    host.endsWith(".local") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  );
}

// Variants worth trying when the first URL is blocked or returns a format
// we cannot store (AVIF): no query string, forced jpeg/webp format params,
// extension swap.
function imageCandidates(raw: string): string[] {
  const base = normalizeImageUrl(raw);
  if (!base) return [];
  const out = new Set<string>([base]);
  const noQuery = base.split("?")[0] ?? base;
  out.add(noQuery);
  for (const fmt of ["jpg", "webp"]) {
    out.add(base.replace(/([?&](?:fm|format|auto)=)[^&]*/gi, `$1${fmt}`));
    out.add(noQuery.replace(/\.avif($|\?)/i, `.${fmt}$1`));
  }
  out.add(base.replace(/\.avif($|\?)/i, ".jpg$1"));
  return [...out].filter(isSafePublicHttps);
}

// Some stores hand out thumbnail URLs (Magento width=64&height=64, e.g.
// Eram/Bocage): dropping the small resize params yields the full-size
// original, which the normalizing proxy then bounds to 800 px.
function stripThumbnailParams(raw: string): string {
  try {
    const u = new URL(normalizeImageUrl(raw));
    let changed = false;
    for (const key of ["width", "height", "canvas", "w", "h"]) {
      const v = u.searchParams.get(key);
      if (v !== null && /^\d+$/.test(v) && parseInt(v) < 400) {
        u.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? u.toString() : raw;
  } catch {
    return raw;
  }
}

// Alternative automated channels for store CDNs that block direct server
// fetches (403 to datacenter IPs, e.g. Citadium/Printemps): public image
// proxies fetch the same public photo from their own network and re-serve
// it. Verified working 2027-01-01: weserv, WordPress Photon, DuckDuckGo.
// weserv/Photon also resize + re-encode to a bounded JPEG with metadata
// stripped — that normalized copy is what we store. The stored imageUrl
// stays the original store URL.
function proxyCandidates(raw: string): string[] {
  const base = normalizeImageUrl(raw);
  if (!isSafePublicHttps(base)) return [];
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    return [];
  }
  const enc = encodeURIComponent(base);
  return [
    `https://images.weserv.nl/?url=${enc}&w=800&h=800&fit=inside&output=jpg&q=80`,
    `https://i0.wp.com/${parsed.hostname}${parsed.pathname}?ssl=1&w=800`,
    `https://external-content.duckduckgo.com/iu/?u=${enc}&f=1&nofb=1`,
  ];
}

async function tryFetchImage(
  ctx: Ctx,
  imageUrl: string,
  referer: string,
): Promise<string | null> {
  try {
    const res = await fetch(imageUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        // Ask for storable formats first; never advertise AVIF.
        Accept: "image/jpeg,image/png,image/webp,image/gif,image/*;q=0.8,*/*;q=0.5",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
        ...(referer ? { Referer: referer } : {}),
        "Sec-Fetch-Dest": "image",
        "Sec-Fetch-Mode": "no-cors",
        "Sec-Fetch-Site": "cross-site",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    if (res.url && !isSafePublicHttps(res.url)) return null;
    const buf = await res.arrayBuffer();
    const sniffed = boundedImage(new Uint8Array(buf));
    if (!sniffed) return null;
    const key = `products/n/${hashKey(imageUrl)}.${sniffed.ext}`;
    await ctx.blobs.put(key, buf, { contentType: sniffed.contentType });
    return key;
  } catch {
    return null;
  }
}

async function fetchImageToBlob(
  ctx: Ctx,
  imageUrl: string,
  referer = "",
): Promise<string | null> {
  // Normalized copy first (800 px JPEG, metadata stripped): thumbnail
  // params stripped so a 64 px thumb becomes the full-size original.
  const stripped = stripThumbnailParams(imageUrl);
  const ordered = [
    ...proxyCandidates(stripped).slice(0, 2),
    ...(stripped !== imageUrl ? proxyCandidates(imageUrl).slice(0, 2) : []),
    ...imageCandidates(stripped),
    ...proxyCandidates(imageUrl).slice(2),
  ];
  for (const candidate of [...new Set(ordered)]) {
    const key = await tryFetchImage(ctx, candidate, referer);
    if (key) return key;
  }
  return null;
}

async function fetchPageImages(productUrl: string): Promise<string[]> {
  try {
    const parsed = new URL(productUrl);
    if (parsed.protocol !== "https:") return [];
    const res = await fetch(productUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    if (res.url && !isSafePublicHttps(res.url)) return [];
    const html = (await res.text()).slice(0, 1200000);
    const patterns = [
      /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/gi,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/gi,
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/gi,
      /<link[^>]+rel=["'](?:image_src|preload)["'][^>]+href=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi,
      /"(?:image|imageUrl|thumbnailUrl|contentUrl|mainImage|primaryImage)"\s*:\s*\[\s*"([^"]+)"/gi,
      /"(?:image|imageUrl|thumbnailUrl|contentUrl|mainImage|primaryImage)"\s*:\s*"([^"]+\.(?:jpe?g|png|webp)[^"]*)"/gi,
      /<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi,
    ];
    const found: string[] = [];
    const push = (raw: string) => {
      let url = normalizeImageUrl(raw);
      try {
        url = new URL(url, productUrl).toString();
      } catch {
        return;
      }
      url = normalizeImageUrl(url);
      if (url && isSafePublicHttps(url) && !found.includes(url)) found.push(url);
    };
    for (const re of patterns) {
      for (const m of html.matchAll(re)) push(m[1] ?? "");
      if (found.length >= 6) break;
    }
    // srcset: take the widest candidate of the first few product images.
    if (found.length < 6) {
      for (const m of html.matchAll(/srcset=["']([^"']+)["']/gi)) {
        const entries = (m[1] ?? "")
          .split(",")
          .map((e) => e.trim().split(/\s+/))
          .filter((e) => e[0] && /\.(?:jpe?g|png|webp)/i.test(e[0]));
        entries.sort((a, b) => parseInt(b[1] ?? "0") - parseInt(a[1] ?? "0"));
        if (entries[0]?.[0]) push(entries[0][0]);
        if (found.length >= 6) break;
      }
    }
    return found.slice(0, 6);
  } catch {
    return [];
  }
}

// Download a product's real photo into owned storage: agent-supplied URLs
// first, then the product page's own og:image / JSON-LD image.
async function downloadProductImage(
  ctx: Ctx,
  productUrl: string,
  imageUrls: string[],
): Promise<{ blobKey: string | null; usedUrl: string }> {
  for (const u of imageUrls) {
    if (!u) continue;
    const key = await fetchImageToBlob(ctx, u, productUrl);
    if (key) return { blobKey: key, usedUrl: normalizeImageUrl(u) };
  }
  for (const pageImage of (await fetchPageImages(productUrl)).slice(0, 3)) {
    const key = await fetchImageToBlob(ctx, pageImage, productUrl);
    if (key) return { blobKey: key, usedUrl: pageImage };
  }
  return { blobKey: null, usedUrl: imageUrls.find(Boolean) ?? "" };
}

const GENERIC_TOKENS = new Set([
  "chaussures", "chaussure", "femme", "femmes", "baskets", "basket", "sneakers",
  "escarpins", "sandales", "bottes", "bottines", "ballerines", "mocassins",
  "talons", "cuir", "noir", "blanc", "beige", "marron", "rouge", "bleu",
  "the", "and", "pour", "avec", "shoes", "women", "woman",
]);

function tokensOf(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

// Last automated channel before the browser agent: web-search the exact
// brand + model (+ colour), open matching product pages on other hosts
// (brand official site, other retailers) and take their main photo.
// A result only counts when its title/URL contains the brand and at least
// one distinctive model token, so a lookalike shoe is never substituted.
async function searchModelImage(
  ctx: Ctx,
  p: { brand: string; name: string; color: string; url: string },
): Promise<{ blobKey: string; usedUrl: string } | null> {
  const brandTokens = tokensOf(p.brand);
  const modelTokens = tokensOf(p.name).filter(
    (t) => !GENERIC_TOKENS.has(t) && !brandTokens.includes(t),
  );
  if (brandTokens.length === 0 || modelTokens.length === 0) return null;
  let productHost = "";
  try {
    productHost = new URL(p.url).hostname;
  } catch {
    return null;
  }
  const query = `${p.brand} ${p.name} ${p.color} chaussures femme`.trim();
  let results: { title: string; url: string | null }[] = [];
  try {
    const res = await ctx.tool.web_search(query);
    const parsed = z
      .object({
        results: z.array(
          z.object({ title: z.string(), url: z.string().nullable() }).passthrough(),
        ),
      })
      .passthrough()
      .safeParse(res.content);
    if (parsed.success) results = parsed.data.results;
  } catch {
    return null;
  }
  let tried = 0;
  for (const r of results) {
    if (!r.url || tried >= 4) continue;
    let host = "";
    try {
      host = new URL(r.url).hostname;
    } catch {
      continue;
    }
    if (host === productHost) continue;
    const hay = tokensOf(`${r.title} ${r.url}`);
    const brandHit = brandTokens.some((t) => hay.includes(t));
    // Every distinctive model token must match (GEORGIA ≠ GEORGIA CHUNKY),
    // and the colour too when known; otherwise leave it to the agent.
    const modelHit = modelTokens.every((t) => hay.includes(t));
    const colorTokens = tokensOf(p.color).filter((t) => t.length >= 3);
    const colorHit = colorTokens.length === 0 || colorTokens.every((t) => hay.includes(t));
    if (!brandHit || !modelHit || !colorHit) continue;
    tried += 1;
    for (const pageImage of await fetchPageImages(r.url)) {
      const key = await fetchImageToBlob(ctx, pageImage, r.url);
      if (key) return { blobKey: key, usedUrl: pageImage };
    }
  }
  return null;
}

const TYPE_PRIORITY: Record<string, number> = {
  "department store / multi-brand": 0,
  "online discount / private sale": 1,
  "brand store / French shoe chain": 2,
  "multi-brand sneaker retailer": 3,
  "outlet": 4,
  "brand store (luxury/designer)": 5,
  "brand store (luxury)": 6,
};

export const Actions = {
  getCatalog: defineAction({
    description: "Returns catalog products (filtered/paged), category and brand facets, the 149-store directory and coverage stats.",
    request: z.object({
      category: z.string().default("all"),
      search: z.string().max(120).default(""),
      brand: z.string().max(120).default(""),
      store: z.string().max(160).default(""),
      color: z.string().max(40).default(""),
      discountOnly: z.boolean().default(false),
      sort: z
        .enum(["new", "priceAsc", "priceDesc", "discount", "heelAsc", "heelDesc", "color"])
        .default("new"),
      limit: z.number().int().min(1).max(200).default(120),
      offset: z.number().int().min(0).default(0),
    }),
    response: z.object({
      products: z.array(productOut),
      totalFiltered: z.number(),
      totalProducts: z.number(),
      categoryCounts: z.record(z.string(), z.number()),
      brands: z.array(z.object({ name: z.string(), count: z.number() })),
      colors: z.array(z.object({ key: z.string(), label: z.string(), count: z.number() })),
      stores: z.array(storeOut),
      checkedStores: z.number(),
      totalStores: z.number(),
      withImages: z.number(),
      imageless: z.number(),
      heelKnown: z.number(),
      unnormalizedImages: z.number(),
      colorsChecked: z.number(),
      colorsRemaining: z.number(),
      goneCount: z.number(),
      verifiedCount: z.number(),
      lastSpawnAt: z.string().nullable(),
      lastSaveAt: z.string().nullable(),
      lastPhotoBackfillAt: z.string().nullable(),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      await assignMissingModelNumbers(ctx);
      const db = ctx.db<typeof schema>();
      const everyRow = await db.select().from(schema.products).orderBy(desc(schema.products.checkedAt), desc(schema.products.id));
      // Models verified gone/sold-out leave the catalog but keep their
      // permanent number (lookup by number still finds them, marked).
      const all = everyRow.filter((p) => p.status !== "gone");
      const goneCount = everyRow.length - all.length;
      const storeRows = await db.select().from(schema.stores).orderBy(asc(schema.stores.name));

      const categoryCounts: Record<string, number> = {};
      const brandCounts = new Map<string, number>();
      const storeCounts = new Map<string, number>();
      for (const p of all) {
        categoryCounts[p.category] = (categoryCounts[p.category] ?? 0) + 1;
        brandCounts.set(p.brand, (brandCounts.get(p.brand) ?? 0) + 1);
        storeCounts.set(p.store, (storeCounts.get(p.store) ?? 0) + 1);
      }

      const q = args.search.trim().toLowerCase();
      const groupOf = new Map(all.map((p) => [p.id, effectiveColorGroup(p.color, p.name, p.photoColorShares)]));
      const baseFiltered = all.filter((p) => {
        if (args.category !== "all" && p.category !== args.category) return false;
        if (args.brand && p.brand !== args.brand) return false;
        if (args.store && p.store !== args.store) return false;
        if (args.discountOnly && !(p.discountPct && p.discountPct > 0)) return false;
        if (q) {
          // A bare number (or #number) finds exactly that model.
          const numMatch = q.match(/^#?(\d+)$/);
          if (numMatch) {
            if (p.modelNo !== parseInt(numMatch[1] ?? "", 10)) return false;
          } else if (!`${p.name} ${p.brand} ${p.store} ${p.color} #${p.modelNo ?? ""}`.toLowerCase().includes(q)) {
            return false;
          }
        }
        return true;
      });
      // Colour facet counts follow the other filters, so the chips always
      // show how many models each colour would give right now.
      const colorCounts = new Map<string, number>();
      for (const p of baseFiltered) {
        const g = groupOf.get(p.id) ?? "unknown";
        colorCounts.set(g, (colorCounts.get(g) ?? 0) + 1);
      }
      let filtered = args.color
        ? baseFiltered.filter((p) => groupOf.get(p.id) === args.color)
        : baseFiltered;
      if (args.sort === "priceAsc") filtered = [...filtered].sort((a, b) => a.priceEur - b.priceEur);
      if (args.sort === "priceDesc") filtered = [...filtered].sort((a, b) => b.priceEur - a.priceEur);
      if (args.sort === "discount") filtered = [...filtered].sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0));
      if (args.sort === "heelAsc" || args.sort === "heelDesc") {
        const dir = args.sort === "heelAsc" ? 1 : -1;
        filtered = [...filtered].sort((a, b) => {
          const ah = a.heelCm ?? parseHeelCm(a.name);
          const bh = b.heelCm ?? parseHeelCm(b.name);
          if (ah === null && bh === null) return 0;
          if (ah === null) return 1;
          if (bh === null) return -1;
          return (ah - bh) * dir;
        });
      }
      if (args.sort === "color") {
        // Same colours together (neutrals, spectrum, metallic,
        // multicolour, unstated last); newest first inside each colour.
        filtered = [...filtered].sort(
          (a, b) =>
            (COLOR_ORDER.get(groupOf.get(a.id) ?? "unknown") ?? 99) -
            (COLOR_ORDER.get(groupOf.get(b.id) ?? "unknown") ?? 99),
        );
      }

      const page = filtered.slice(args.offset, args.offset + args.limit);
      const products = await Promise.all(
        page.map(async (p) => ({
          id: p.id,
          modelNo: p.modelNo ?? 0,
          url: p.url,
          name: p.name,
          brand: p.brand,
          store: p.store,
          category: p.category,
          priceEur: p.priceEur,
          oldPriceEur: p.oldPriceEur,
          discountPct: p.discountPct,
          image: p.imageBlobKey ? await ctx.blobs.getUrl(p.imageBlobKey).catch(() => null) : null,
          hasImageUrl: Boolean(p.imageUrl),
          color: p.color,
          colorGroup: groupOf.get(p.id) ?? "unknown",
          colorLabel: COLOR_LABEL.get(groupOf.get(p.id) ?? "unknown") ?? "ფერი არ წერია",
          sizes: p.sizes,
          heelCm: p.heelCm ?? parseHeelCm(p.name),
          status: p.status,
          statusCheckedAt: p.statusCheckedAt ? p.statusCheckedAt.toISOString() : null,
          checkedAt: p.checkedAt.toISOString(),
        })),
      );

      return {
        products,
        totalFiltered: filtered.length,
        totalProducts: all.length,
        categoryCounts,
        brands: [...brandCounts.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        colors: COLOR_GROUPS.filter((g) => (colorCounts.get(g.key) ?? 0) > 0).map((g) => ({
          key: g.key,
          label: g.label,
          count: colorCounts.get(g.key) ?? 0,
        })),
        stores: storeRows.map((s) => ({
          name: s.name,
          type: s.type,
          brands: s.brands,
          address: s.address,
          website: s.website,
          notes: s.notes,
          checkedAt: s.checkedAt ? s.checkedAt.toISOString() : null,
          checkNote: s.checkNote,
          productCount: storeCounts.get(s.name) ?? 0,
          siteTotal: s.siteTotal,
        })),
        checkedStores: storeRows.filter((s) => s.checkedAt).length,
        totalStores: storeRows.length,
        withImages: all.filter((p) => p.imageBlobKey).length,
        imageless: all.filter((p) => !p.imageBlobKey).length,
        heelKnown: all.filter((p) => (p.heelCm ?? parseHeelCm(p.name)) !== null).length,
        unnormalizedImages: all.filter(
          (p) => p.imageBlobKey && !p.imageBlobKey.startsWith("products/n/"),
        ).length,
        colorsChecked: all.filter((p) => p.photoColorShares && p.photoColorShares !== "{}").length,
        colorsRemaining: all.filter((p) => p.imageUrl && !p.photoColorShares).length,
        goneCount,
        verifiedCount: all.filter((p) => p.statusCheckedAt).length,
        lastSpawnAt: await getMeta(ctx, "last_spawn_at"),
        lastSaveAt: await getMeta(ctx, "last_save_at"),
        lastPhotoBackfillAt: await getMeta(ctx, "last_photo_backfill_at"),
      };
    },
  }),

  refreshCatalog: defineAction({
    description: "Starts parallel background agents that deeply paginate the next batch of Paris shoe stores (all listing pages, sale listings first) and save verified models via saveProducts. Used by the schedule and the manual refresh button.",
    request: z.object({
      batchSize: z.number().int().min(1).max(40).default(20),
      storeNames: z.array(z.string().max(160)).max(30).default([]),
    }),
    response: z.object({ ok: z.boolean(), message: z.string(), stores: z.array(z.string()) }),
    async handler(ctx, args) {
      // Owner, agent/schedule delegate, or a system invocation without a
      // viewer (post-submit populate, schedule). An identified
      // non-owner guest is rejected.
      try {
        assertCanWrite(ctx);
      } catch {
        return { ok: false, message: "განახლება მხოლოდ მფლობელს შეუძლია.", stores: [] };
      }
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const storeRows = await db.select().from(schema.stores);
      const productRows = await db
        .select({ store: schema.products.store })
        .from(schema.products);
      const counts = new Map<string, number>();
      for (const r of productRows) counts.set(r.store, (counts.get(r.store) ?? 0) + 1);

      let batch: typeof storeRows;
      if (args.storeNames.length > 0) {
        batch = storeRows.filter((s) => args.storeNames.includes(s.name));
      } else {
        // Skip stores a still-running agent claimed in the last 6 hours,
        // so frequent scheduled runs never double up on one store.
        const claimCutoff = Date.now() - 6 * 3600_000;
        const free = storeRows.filter(
          (s) => !s.claimedAt || s.claimedAt.getTime() < claimCutoff,
        );
        const pool = free.length > 0 ? free : storeRows;
        batch = [...pool]
          .sort((a, b) => {
            // Unchecked stores first.
            const aNew = a.checkedAt ? 1 : 0;
            const bNew = b.checkedAt ? 1 : 0;
            if (aNew !== bNew) return aNew - bNew;
            // Then the shallowest coverage: biggest gap between models
            // on the store's site and models already collected.
            const aGap = a.siteTotal ? a.siteTotal - (counts.get(a.name) ?? 0) : 0;
            const bGap = b.siteTotal ? b.siteTotal - (counts.get(b.name) ?? 0) : 0;
            if (aGap !== bGap) return bGap - aGap;
            // Then fewest collected, then longest since checked.
            const aCount = counts.get(a.name) ?? 0;
            const bCount = counts.get(b.name) ?? 0;
            if (aCount !== bCount) return aCount - bCount;
            const at = a.checkedAt ? a.checkedAt.getTime() : 0;
            const bt = b.checkedAt ? b.checkedAt.getTime() : 0;
            if (at !== bt) return at - bt;
            return (TYPE_PRIORITY[a.type] ?? 9) - (TYPE_PRIORITY[b.type] ?? 9) || a.name.localeCompare(b.name);
          })
          .slice(0, args.batchSize);
      }
      if (batch.length === 0) return { ok: false, message: "მაღაზიები ვერ მოიძებნა.", stores: [] };

      // Claim the batch before spawning so the next scheduled run picks
      // different stores while these agents are still working.
      const now = new Date();
      for (const s of batch) {
        await db
          .update(schema.stores)
          .set({ claimedAt: now })
          .where(eq(schema.stores.id, s.id));
      }

      const buildMessage = (group: typeof batch) => {
        const list = group
          .map(
            (s, i) =>
              `${i + 1}. ${s.name} | ტიპი: ${s.type} | ბრენდები: ${s.brands} | მისამართი: ${s.address} | საიტი: ${s.website || "(ბაზაში არ არის — იპოვე ოფიციალური საიტი)"} | შენიშვნა: ${s.notes} | კატალოგში უკვეა: ${counts.get(s.name) ?? 0} მოდელი${s.siteTotal ? ` (საიტზე სულ ~${s.siteTotal})` : ""}`,
          )
          .join("\n");
        return `შენ ღრმად ავსებ ნათიას შიდა ფეხსაცმლის კატალოგს (Space slug: p-exsac-melebis-shida-saiti-parizidan). მიზანი: ამ მაღაზიების საიტებზე არსებული ყველა ქალის ფეხსაცმლის მოდელი მოხვდეს კატალოგში — არა მხოლოდ პირველი გვერდის 15-30 მოდელი. ნათიამ თქვა, რომ მოდელები ცოტაა, ამიტომ სიღრმე და რაოდენობა პრიორიტეტია. ახლა ამუშავე ეს ${group.length} მაღაზია:

${list}

როგორ შეაგროვო ღრმად (სავალდებულოა):
1. თითოეული მაღაზიისთვის გახსენი ოფიციალური საიტი (თუ საიტი მითითებული არ არის, იპოვე ოფიციალური; მარკეტპლეისები/გადამყიდველები არ გამოიყენო ამ მაღაზიის სახელით, გარდა იმ შემთხვევისა როცა თავად მაღაზიაა ონლაინ-პლატფორმა).
2. ჯერ გახსენი ქალის ფეხსაცმლის ფასდაკლებების სია (soldes / promotions / outlet / dernières démarques), მერე ყველა კატეგორიის სია: escarpins/talons, bottes/bottines, chaussures plates, baskets/sneakers, sandales, ballerines/mocassins და ა.შ.
3. თითოეულ სიაში გადაფურცლე ყველა გვერდი ბოლომდე: "page suivante", ?page=2,3,4..., "voir plus" / "charger plus" ღილაკი, უსასრულო სქროლი — სანამ ახალი მოდელები აღარ გამოჩნდება. პირველ გვერდზე არ გაჩერდე. სიის სათაურში ხშირად წერია სულ რამდენი მოდელია ("X articles/produits") — დაიმახსოვრე ეს რიცხვი და გააგრძელე, სანამ შეგროვებული ამ რიცხვს არ მიუახლოვდება.
4. რაოდენობის მინიმუმი: თუ მაღაზიის სიაში 100+ მოდელია, ამ გაშვებაში მინიმუმ 100 შეინახე; თუ 300+ არის (დიდი უნივერმაღები/პლატფორმები), მინიმუმ 300 — ჯერ ფასდაკლებული, მერე ყველა კატეგორიიდან. პატარა ბრენდის მაღაზიაში ყველა მოდელი შეაგროვე, თუნდაც 20 იყოს. თუ სია იმდენად დიდია, რომ ერთ გაშვებაში ვერ ამოწურე, note-ში დაწერე სად გაჩერდი (რომელი კატეგორია/გვერდი), რომ შემდეგმა გაშვებამ იქიდან გააგრძელოს — დუბლიკატები URL-ით თავად იფილტრება.
5. სიჩქარე: მონაცემები აიღე პირდაპირ სიის ბარათებიდან (სახელი, ბრენდი, ფასი, ძველი ფასი, ფოტო, ლინკი) — თითოეული პროდუქტის გვერდი ცალკე მხოლოდ მაშინ გახსენი, თუ ბარათზე ფასი ან ფოტო არ ჩანს. შეინახე ეტაპობრივად: ყოველი ~40 მოდელის შემდეგ გამოიძახე saveProducts და გააგრძელე ფურცვლა, ბოლოსთვის არ მოაგროვო.
6. მხოლოდ ის, რაც გვერდზე რეალურად ნახე: მოდელის სახელი, ბრენდი, მაღაზია (ზუსტად ზემოთ მოცემული სახელი), ფასი ევროში (EUR), ძველი ფასი თუ ნაჩვენებია, პროდუქტის პირდაპირი ლინკი, ფოტოს პირდაპირი URL (imageUrl — სავალდებულოა ყველა მოდელზე: აიღე მთავარი ფოტოს სრული https მისამართი და imageUrls-ში ჩაწერე კიდევ 1-3 ალტერნატიული ვარიანტი — სხვა ზომა/ფორმატი იმავე ფოტოსი; ფოტოს გარეშე მოდელი მხოლოდ მაშინ შეინახე, თუ გვერდზე ფოტო მართლა არ არის), ფერი (სავალდებულოა, თუ ბარათზე, სახელში ან ფერის არჩევანში ჩანს — ჩაწერე ზუსტად როგორც საიტზე წერია, მაგ. "Noir", "Beige doré", "Rouge bordeaux"; კატალოგი ფერებით ლაგდება, ამიტომ ფერის გარეშე არ დატოვო, თუ სადმე წერია; თუ არსად წერია, ცარიელი დატოვე — ფოტოდან არ გამოიგონო) და ზომები თუ ჩანს. სხვადასხვა ფერის ვარიანტი ცალკე ბარათით/URL-ით ცალკე მოდელია. არაფერი გამოიგონო — არც ფასი, არც ფოტო, არც მოდელი. თუ ფასი ევროში არ არის ან მოდელი ქალის არ არის, გამოტოვე.
7. კატეგორია აირჩიე მხოლოდ ამ სიიდან: heels (მაღალქუსლიანი: escarpins, talons, sandales à talons), boots (ჩექმა/ბოტილიონი: bottes, bottines, cuissardes), low (დაბალი ფეხსაცმელი: derbies, richelieus, chaussures plates დახურული), sport (სპორტული/სნიკერი: baskets, sneakers, running), open (ღია: sandales plates, mules, tongs, espadrilles ღია), ballet (ბალეტკა/მოკასინი: ballerines, mocassins, loafers, babies დაბალქუსლიანი), other (სხვა).
8. შეინახე პარტიებად (მაქსიმუმ 40 მოდელი ერთ გამოძახებაზე) ამ Space-ის saveProducts action-ით: slug "p-exsac-melebis-shida-saiti-parizidan", action "saveProducts", args: { products: [{ name, brand, store, category, priceEur, oldPriceEur (ან null), url, imageUrl, imageUrls, color, sizes, heelHeightCm }] }. heelHeightCm — ქუსლის სიმაღლე სანტიმეტრებში, მხოლოდ თუ ბარათზე/სახელში/გვერდზე მითითებულია ("hauteur du talon", "talon 8 cm" და ა.შ.); თუ არ წერია, null — არ გამოიგონო და ამისთვის ცალკე გვერდები არ გახსნა.
9. როცა მაღაზიას დაამთავრებ, გამოიძახე markStoreChecked იმავე slug-ზე: { name: "<მაღაზიის სახელი>", website: "<ოფიციალური საიტის მთავარი გვერდის URL>", siteTotal: <საიტზე ქალის ფეხსაცმლის მოდელების სრული რაოდენობა სიების მიხედვით, ან null თუ ვერ გაარკვიე>, note: "<რამდენი მოდელი შეაგროვე სულ / საიტზე რამდენია / რომელ გვერდამდე მიხვედი / რა ვერ გაიხსნა>" }. თუ საიტი ვერ გაიხსნა ან მოდელები ვერ მოიძებნა, მაინც მონიშნე და note-ში დაწერე მიზეზი.
10. თუ ხელახალი შემოწმებისას დარწმუნდები, რომ ადრე შენახული მოდელი აღარ იყიდება/გვერდი აღარ არსებობს, გამოიძახე removeProducts { urls: [...] } მხოლოდ დადასტურებულად გამქრალებზე.
11. saveProducts პასუხში აბრუნებს withImages რაოდენობას და imagelessUrls სიას — იმ მოდელებს ფოტო ვერ ჩამოიტვირთა (ხშირად მაღაზიის CDN სერვერს ბლოკავს, მაგ. Printemps/Citadium). თითოეულზე სწრაფად სცადე: (ა) ფოტოს ფაილი თავად ჩამოტვირთე ბრაუზერით/curl-ით; (ბ) იგივე ფოტო საჯარო სურათის პროქსით: https://images.weserv.nl/?url=<urlencoded>&output=jpg , https://external-content.duckduckgo.com/iu/?u=<urlencoded>&f=1&nofb=1 , https://i0.wp.com/<host>/<path>?ssl=1 ; (გ) ზუსტად იმავე მოდელისა და ფერის ფოტო ბრენდის ოფიციალური საიტიდან ან სხვა მაღაზიიდან; (დ) ბოლო მეთოდად პროდუქტის გვერდის screenshot-იდან მთავარი ფოტოს ამოჭრა. შემდეგ გამოიძახე saveProductImage { url: "<პროდუქტის ლინკი>", image: {"$file": "<ფაილის გზა>"} }. ფაილი უნდა იყოს მაქსიმუმ 1600px გრძელი მხარით და 900KB-მდე, სასურველია JPEG — დიდი ორიგინალი/screenshot ჯერ შეამცირე. ფოტოებზე დიდხანს არ გაიჭედო — თუ რამდენიმე მოდელის ფოტო ვერ ჩამოიტვირთა, განაგრძე მოდელების შეგროვება; აკლებული ფოტოებს ცალკე ავტომატიკა ყოველ 6 საათში ამატებს.
ბოლოს მოკლედ შეაჯამე: რომელ მაღაზიაზე რამდენი მოდელი შეინახე, საიტზე სულ რამდენი იყო და რამდენს აქვს ფოტო.`;
      };

      // Parallel agents, 3 stores each: depth per store stays high while
      // the whole 149-store rotation moves several times faster.
      const groups: (typeof batch)[] = [];
      for (let i = 0; i < batch.length; i += 2) groups.push(batch.slice(i, i + 2));
      const results = await Promise.all(
        groups.map((g) => ctx.agent.spawnTask(buildMessage(g), { expectsAction: "saveProducts" })),
      );
      const started = results.filter((r) => r.ok).length;
      if (started === 0) {
        return { ok: false, message: "განახლების დაწყება ვერ მოხერხდა. სცადე მოგვიანებით.", stores: [] };
      }
      await setMeta(ctx, "last_spawn_at", new Date().toISOString());
      await setMeta(ctx, "last_spawn_stores", batch.map((s) => s.name).join(", "));
      ctx.invalidateQueries();
      return {
        ok: true,
        message: `ღრმა შეგროვება დაიწყო პარალელურად (${started} აგენტი): ${batch.map((s) => s.name).join(", ")}. თითოეული მაღაზიის ყველა გვერდი გადაიფურცლება და მოდელები ეტაპობრივად დაემატება.`,
        stores: batch.map((s) => s.name),
      };
    },
  }),

  saveProducts: defineAction({
    description: "Saves verified shoe models collected from store sites (upsert by product URL, downloads photo into owned storage). Called by the catalog refresh agent.",
    request: z.object({
      products: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(300),
            brand: z.string().trim().min(1).max(120),
            store: z.string().trim().min(1).max(160),
            category: categorySchema,
            priceEur: z.number().positive().max(100000),
            oldPriceEur: z.number().positive().max(100000).nullable().default(null),
            url: z.string().trim().min(8).max(2000),
            imageUrl: z.string().trim().max(2000).default(""),
            imageUrls: z.array(z.string().trim().max(2000)).max(4).default([]),
            color: z.string().max(120).default(""),
            sizes: z.string().max(200).default(""),
            heelHeightCm: z.number().min(0.5).max(20).nullable().default(null),
          }),
        )
        .min(1)
        .max(60),
    }),
    response: z.object({
      saved: z.number(),
      withImages: z.number(),
      imagelessUrls: z.array(z.string()),
    }),
    async handler(ctx, args) {
      assertCanWrite(ctx);
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const knownStores = new Set(
        (await db.select({ name: schema.stores.name }).from(schema.stores)).map((r) => r.name),
      );
      for (const p of args.products) {
        if (!knownStores.has(p.store)) {
          throw new Error(`უცნობი მაღაზია: ${p.store}. გამოიყენე კატალოგის 149 მაღაზიიდან ერთ-ერთი.`);
        }
        if (!isSafePublicHttps(normalizeImageUrl(p.url))) {
          throw new Error("პროდუქტის ლინკი უნდა იყოს საჯარო https მისამართი.");
        }
      }
      const now = new Date();
      const urls = args.products.map((p) => p.url);
      const existing = await db.select().from(schema.products).where(inArray(schema.products.url, urls));
      const byUrl = new Map(existing.map((p) => [p.url, p]));

      let withImages = 0;
      const imagelessUrls: string[] = [];
      const rows: (typeof schema.products.$inferInsert)[] = [];
      for (let i = 0; i < args.products.length; i += 12) {
        const chunk = args.products.slice(i, i + 12);
        const prepared = await Promise.all(
          chunk.map(async (p) => {
            const prev = byUrl.get(p.url);
            let imageBlobKey: string | null = prev?.imageBlobKey ?? null;
            let usedImageUrl = p.imageUrl || prev?.imageUrl || "";
            const supplied = [p.imageUrl, ...p.imageUrls].filter(Boolean);
            if (
              !imageBlobKey ||
              (supplied.length > 0 &&
                (!supplied.includes(prev?.imageUrl ?? "") ||
                  !imageBlobKey.startsWith("products/n/")))
            ) {
              const got = await downloadProductImage(ctx, p.url, supplied);
              if (got.blobKey) {
                imageBlobKey = got.blobKey;
                usedImageUrl = got.usedUrl || usedImageUrl;
              } else if (!imageBlobKey && got.usedUrl) {
                usedImageUrl = got.usedUrl;
              }
            }
            if (imageBlobKey) withImages += 1;
            else imagelessUrls.push(p.url);
            // Colour from the photo pixels, so a wrong stated colour
            // never mixes the colour filters. Re-measured when the
            // photo changes.
            let photoColorShares = prev?.photoColorShares ?? "";
            let photoColorAt = prev?.photoColorAt ?? null;
            if (usedImageUrl && (!photoColorShares || usedImageUrl !== prev?.imageUrl)) {
              const shares = await analyzePhotoColor(usedImageUrl);
              photoColorShares = shares ? JSON.stringify(shares) : "{}";
              photoColorAt = now;
            }
            const discountPct =
              p.oldPriceEur && p.oldPriceEur > p.priceEur
                ? Math.round((1 - p.priceEur / p.oldPriceEur) * 100)
                : null;
            return {
              url: p.url,
              name: p.name,
              brand: p.brand,
              store: p.store,
              category: p.category,
              priceEur: p.priceEur,
              oldPriceEur: p.oldPriceEur && p.oldPriceEur > p.priceEur ? p.oldPriceEur : null,
              discountPct,
              imageBlobKey,
              imageUrl: usedImageUrl,
              color: p.color,
              sizes: p.sizes,
              heelCm: p.heelHeightCm ?? parseHeelCm(p.name) ?? prev?.heelCm ?? null,
              photoColorShares,
              photoColorAt,
              status: "active",
              statusCheckedAt: now,
              statusNote: "",
              checkedAt: now,
              createdAt: prev?.createdAt ?? now,
            };
          }),
        );
        rows.push(...prepared);
      }

      for (const row of rows) {
        await db
          .insert(schema.products)
          .values({
            ...row,
            modelNo: sql`(SELECT COALESCE(MAX(model_no), 0) + 1 FROM products)`,
          })
          .onConflictDoUpdate({
            target: schema.products.url,
            set: {
              name: row.name,
              brand: row.brand,
              store: row.store,
              category: row.category,
              priceEur: row.priceEur,
              oldPriceEur: row.oldPriceEur,
              discountPct: row.discountPct,
              imageBlobKey: row.imageBlobKey,
              imageUrl: row.imageUrl,
              color: row.color,
              sizes: row.sizes,
              heelCm: row.heelCm,
              photoColorShares: row.photoColorShares,
              photoColorAt: row.photoColorAt,
              status: row.status,
              statusCheckedAt: row.statusCheckedAt,
              statusNote: row.statusNote,
              checkedAt: row.checkedAt,
            },
          });
      }
      await setMeta(ctx, "last_save_at", now.toISOString());
      ctx.invalidateQueries();
      return { saved: rows.length, withImages, imagelessUrls };
    },
  }),

  saveProductImage: defineAction({
    description:
      "Stores a downloaded product photo file (pass image as {\"$file\": \"<path>\"}) as the card photo for the product with this URL. Used when the store CDN blocks server-side download.",
    request: z.object({
      url: z.string().trim().min(8).max(2000),
      image: z.union([
        z.string().min(1).max(12000000),
        z
          .object({
            dataBase64: z.string().max(12000000).optional(),
            base64: z.string().max(12000000).optional(),
            data: z.string().max(12000000).optional(),
            mimeType: z.string().max(100).optional(),
            contentType: z.string().max(100).optional(),
            filename: z.string().max(300).optional(),
          })
          .passthrough(),
      ]),
      imageUrl: z.string().trim().max(2000).default(""),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      assertCanWrite(ctx);
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.products)
        .where(eq(schema.products.url, args.url))
        .limit(1);
      const product = rows[0];
      if (!product) return { ok: false, message: "მოდელი კატალოგში ვერ მოიძებნა." };
      const raw =
        typeof args.image === "string"
          ? args.image
          : (args.image.dataBase64 ?? args.image.base64 ?? args.image.data ?? "");
      const b64 = raw.includes(";base64,") ? (raw.split(";base64,")[1] ?? "") : raw;
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0));
      } catch {
        return { ok: false, message: "ფოტოს ფაილი ვერ წაიკითხა." };
      }
      if (bytes.byteLength === 0) {
        return { ok: false, message: "ფოტოს ფაილი ცარიელია." };
      }
      const sniffed = sniffImage(bytes);
      if (!sniffed) {
        return { ok: false, message: "ფაილი ფოტო არ არის (საჭიროა JPG, PNG, WEBP ან GIF)." };
      }
      // Bounded photos only: oversized originals/screenshots and tiny
      // thumbnails are what broke the public-link image check.
      const dims = imageDimensions(bytes);
      if (!dims || Math.min(dims.w, dims.h) < MIN_IMAGE_SIDE) {
        return {
          ok: false,
          message: "ფოტო ძალიან პატარაა (ესკიზი/თამბნეილი). ჩამოტვირთე სრული ზომის ფოტო, მინიმუმ 150px მოკლე მხარით.",
        };
      }
      if (Math.max(dims.w, dims.h) > MAX_IMAGE_SIDE || bytes.byteLength > MAX_IMAGE_BYTES) {
        return {
          ok: false,
          message: `ფოტო ძალიან დიდია (${dims.w}x${dims.h}). შეამცირე მაქსიმუმ 1600px გრძელ მხარეზე, სასურველია JPEG, და კიდევ სცადე.`,
        };
      }
      const key = `products/n/${hashKey(args.url)}.${sniffed.ext}`;
      await ctx.blobs.put(key, bytes, { contentType: sniffed.contentType });
      // Measure the shoe colour from this photo too (directly when the
      // file is PNG, otherwise via its source URL through the proxy).
      let shares: ColorShares | null = null;
      if (sniffed.ext === "png") {
        const img = await decodePng(bytes);
        if (img) shares = photoColorShares(img);
      }
      if (!shares) {
        const src = args.imageUrl || product.imageUrl;
        if (src) shares = await analyzePhotoColor(src);
      }
      await db
        .update(schema.products)
        .set({
          imageBlobKey: key,
          ...(args.imageUrl ? { imageUrl: normalizeImageUrl(args.imageUrl) } : {}),
          photoColorShares: shares ? JSON.stringify(shares) : "",
          photoColorAt: shares ? new Date() : null,
        })
        .where(eq(schema.products.id, product.id));
      await setMeta(ctx, "last_save_at", new Date().toISOString());
      ctx.invalidateQueries();
      return { ok: true, message: "ფოტო შეინახა." };
    },
  }),

  backfillImages: defineAction({
    description:
      "Downloads real photos for catalog models that have none: retries server-side download, then starts a background agent for the rest (browser download + saveProductImage).",
    request: z.object({
      limit: z.number().int().min(1).max(120).default(30),
      spawnAgent: z.boolean().default(true),
      // Scheduled runs pass a cooldown so the browser agent is not
      // re-spawned every few hours for the same stubborn models.
      agentCooldownHours: z.number().min(0).max(72).default(0),
    }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      attempted: z.number(),
      downloaded: z.number(),
      remaining: z.number(),
      agentStarted: z.boolean(),
    }),
    async handler(ctx, args) {
      try {
        assertCanWrite(ctx);
      } catch {
        return {
          ok: false,
          message: "ფოტოების ჩამოტვირთვა მხოლოდ მფლობელს შეუძლია.",
          attempted: 0,
          downloaded: 0,
          remaining: 0,
          agentStarted: false,
        };
      }
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const imageless = await db
        .select()
        .from(schema.products)
        .where(isNull(schema.products.imageBlobKey))
        .limit(args.limit);
      if (imageless.length === 0) {
        return {
          ok: true,
          message: "ყველა მოდელს ფოტო აქვს.",
          attempted: 0,
          downloaded: 0,
          remaining: 0,
          agentStarted: false,
        };
      }
      let downloaded = 0;
      const remaining: typeof imageless = [];
      for (let i = 0; i < imageless.length; i += 5) {
        const chunk = imageless.slice(i, i + 5);
        const results = await Promise.all(
          chunk.map(async (p) => {
            const got = await downloadProductImage(ctx, p.url, [p.imageUrl].filter(Boolean));
            return { p, got };
          }),
        );
        for (const { p, got } of results) {
          if (got.blobKey) {
            downloaded += 1;
            await db
              .update(schema.products)
              .set({
                imageBlobKey: got.blobKey,
                ...(got.usedUrl ? { imageUrl: got.usedUrl } : {}),
              })
              .where(eq(schema.products.id, p.id));
          } else {
            remaining.push(p);
          }
        }
      }
      // Channel 2: web-search the exact model on the brand's official
      // site / other retailers and take that page's main photo.
      const stillRemaining: typeof imageless = [];
      const toSearch = remaining.slice(0, 15);
      stillRemaining.push(...remaining.slice(15));
      for (let i = 0; i < toSearch.length; i += 5) {
        const chunk = toSearch.slice(i, i + 5);
        const results = await Promise.all(
          chunk.map(async (p) => ({ p, got: await searchModelImage(ctx, p) })),
        );
        for (const { p, got } of results) {
          if (got) {
            downloaded += 1;
            await db
              .update(schema.products)
              .set({ imageBlobKey: got.blobKey, imageUrl: got.usedUrl })
              .where(eq(schema.products.id, p.id));
          } else {
            stillRemaining.push(p);
          }
        }
      }
      remaining.length = 0;
      remaining.push(...stillRemaining);
      await setMeta(ctx, "last_photo_backfill_at", new Date().toISOString());
      if (downloaded > 0) {
        await setMeta(ctx, "last_save_at", new Date().toISOString());
        ctx.invalidateQueries();
      }
      let agentStarted = false;
      const lastAgentAt = await getMeta(ctx, "last_photo_agent_at");
      const cooldownMs = args.agentCooldownHours * 3600_000;
      const agentCoolingDown =
        cooldownMs > 0 &&
        lastAgentAt !== null &&
        Date.now() - new Date(lastAgentAt).getTime() < cooldownMs;
      if (args.spawnAgent && remaining.length > 0 && !agentCoolingDown) {
        const list = remaining
          .map((p) => `- ${p.brand} ${p.name}${p.color ? ` (${p.color})` : ""} — ${p.store} — ${p.url}`)
          .join("\n");
        const message = `ნათიას შიდა ფეხსაცმლის კატალოგში (Space slug: p-exsac-melebis-shida-saiti-parizidan) ამ ${remaining.length} მოდელს ფოტო აკლია. სერვერიდან ჩამოტვირთვა ვცადეთ და მაღაზიების CDN-მა დაბლოკა (მაგ. Printemps/Citadium 403-ს აბრუნებს). შენი ამოცანა: თითოეულ მოდელს რეალური ფოტო ჩამოუტვირთე ჩვენს საიტზე, რომ ბარათზე მოდელი პირდაპირ ჩანდეს, მაღაზიის გვერდზე გადასვლის გარეშე.

მოდელები:
${list}

თითოეულზე სცადე მეთოდები ამ თანმიმდევრობით, სანამ ერთ-ერთი არ იმუშავებს:
1. გახსენი პროდუქტის გვერდი ბრაუზერით, აიღე მთავარი ფოტოს პირდაპირი URL და ფაილი ჩამოტვირთე (ბრაუზერიდან შენახვა/დაუნლოუდი ან curl).
2. თუ CDN პირდაპირ ჩამოტვირთვას ბლოკავს, იგივე ფოტო ჩამოტვირთე საჯარო სურათის პროქსით curl-ით (ფოტოს URL ჩასვი კოდირებულად): https://images.weserv.nl/?url=<urlencoded>&output=jpg , https://external-content.duckduckgo.com/iu/?u=<urlencoded>&f=1&nofb=1 , https://i0.wp.com/<host>/<path>?ssl=1 . ჩამოტვირთული ფაილი შეამოწმე, რომ მართლა ფოტოა (არა HTML შეცდომა).
3. თუ მაღაზიის ფოტო ვერანაირად ვერ ჩამოიტვირთა, იპოვე ზუსტად იმავე მოდელისა და ფერის ფოტო ბრენდის ოფიციალურ საიტზე ან სხვა მაღაზიაში (image search-ითაც შეგიძლია) და ის ჩამოტვირთე. სხვა მოდელის, სხვა ფერის ან მსგავსი ფეხსაცმლის ფოტო არასდროს გამოიყენო.
4. ბოლო მეთოდი: პროდუქტის გვერდს ბრაუზერში გადაუღე screenshot ისე, რომ მთავარი ფოტო მთლიანად ჩანდეს, ამოჭერი მხოლოდ ფოტოს არე (ტექსტის, ფასისა და ღილაკების გარეშე) და ეს ფაილი შეინახე.
5. ფაილი უნდა იყოს მაქსიმუმ 1600px გრძელი მხარით და 900KB-მდე, სასურველია JPEG — დიდი ორიგინალი ან screenshot ჯერ შეამცირე (მაგ. Python PIL-ით), თორემ სერვერი უარყოფს. გამოიძახე ამ Space-ის saveProductImage action: slug "p-exsac-melebis-shida-saiti-parizidan", action "saveProductImage", args: { url: "<პროდუქტის ლინკი ზემოთ სიიდან, ზუსტად როგორც წერია>", image: {"$file": "<ჩამოტვირთული ფოტოს ფაილის გზა>"}, imageUrl: "<ფოტოს წყაროს URL, თუ იცი>" }.
6. თუ პასუხი ok:false არის, მიზეზი გაასწორე და კიდევ სცადე.
ბოლოს მოკლედ შეაჯამე: რამდენ მოდელს ჩამოეტვირთა ფოტო და რომელს ვერა, რატომ.`;
        const res = await ctx.agent.spawnTask(message, { expectsAction: "saveProductImage" });
        agentStarted = res.ok;
        if (agentStarted) {
          await setMeta(ctx, "last_spawn_at", new Date().toISOString());
          await setMeta(ctx, "last_photo_agent_at", new Date().toISOString());
        }
      }
      return {
        ok: true,
        message:
          remaining.length === 0
            ? `ფოტო ჩამოიტვირთა ${downloaded} მოდელზე — ახლა ყველას ფოტო აქვს.`
            : `სერვერიდან ჩამოიტვირთა ${downloaded} ფოტო, დარჩა ${remaining.length}.${agentStarted ? " დანარჩენებს აგენტი ბრაუზერიდან ჩამოტვირთავს." : ""}`,
        attempted: imageless.length,
        downloaded,
        remaining: remaining.length,
        agentStarted,
      };
    },
  }),

  getProductByNumber: defineAction({
    description:
      "Finds the exact shoe model by its permanent card number (#1, #2, ...), e.g. when Natia names a number for a video, photo or poster. Returns the model or null.",
    request: z.object({
      number: z.number().int().min(1).max(1000000),
    }),
    response: z.object({ product: productOut.nullable() }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      await assignMissingModelNumbers(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.products)
        .where(eq(schema.products.modelNo, args.number))
        .limit(1);
      const p = rows[0];
      if (!p) return { product: null };
      const group = effectiveColorGroup(p.color, p.name, p.photoColorShares);
      return {
        product: {
          id: p.id,
          modelNo: p.modelNo ?? 0,
          url: p.url,
          name: p.name,
          brand: p.brand,
          store: p.store,
          category: p.category,
          priceEur: p.priceEur,
          oldPriceEur: p.oldPriceEur,
          discountPct: p.discountPct,
          image: p.imageBlobKey ? await ctx.blobs.getUrl(p.imageBlobKey).catch(() => null) : null,
          hasImageUrl: Boolean(p.imageUrl),
          color: p.color,
          colorGroup: group,
          colorLabel: COLOR_LABEL.get(group) ?? "ფერი არ წერია",
          sizes: p.sizes,
          heelCm: p.heelCm ?? parseHeelCm(p.name),
          status: p.status,
          statusCheckedAt: p.statusCheckedAt ? p.statusCheckedAt.toISOString() : null,
          checkedAt: p.checkedAt.toISOString(),
        },
      };
    },
  }),

  verifyProducts: defineAction({
    description:
      "Permanent per-model monitoring: re-checks the oldest-checked store product pages for current price, discount and availability. Ended discounts and price changes are updated; removed or sold-out models are marked gone and leave the catalog while keeping their permanent number. Runs on a schedule; resumable rotation over all models.",
    request: z.object({
      limit: z.number().int().min(1).max(900).default(300),
    }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      checked: z.number(),
      priceChanged: z.number(),
      markedGone: z.number(),
      unknown: z.number(),
      unchecked: z.number(),
    }),
    async handler(ctx, args) {
      try {
        assertCanWrite(ctx);
      } catch {
        return { ok: false, message: "მონიტორინგი მხოლოდ მფლობელს შეუძლია.", checked: 0, priceChanged: 0, markedGone: 0, unknown: 0, unchecked: 0 };
      }
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.products);
      const rotation = [...all].sort((a, b) => {
        const at = a.statusCheckedAt?.getTime() ?? 0;
        const bt = b.statusCheckedAt?.getTime() ?? 0;
        return at - bt || a.id - b.id;
      });
      const batch = rotation.slice(0, args.limit);
      let checked = 0;
      let priceChanged = 0;
      let markedGone = 0;
      let unknown = 0;
      const unknownRows: typeof batch = [];
      const startedAt = Date.now();
      for (let i = 0; i < batch.length; i += 16) {
        if (Date.now() - startedAt > 100_000) break;
        const chunk = batch.slice(i, i + 16);
        await Promise.all(
          chunk.map(async (p) => {
            const result = await checkProductPage(p.url, p.priceEur);
            checked += 1;
            const now = new Date();
            if (result.outcome === "gone") {
              if (p.status !== "gone") markedGone += 1;
              await db
                .update(schema.products)
                .set({ status: "gone", statusCheckedAt: now, statusNote: result.note })
                .where(eq(schema.products.id, p.id));
              return;
            }
            if (result.outcome === "unknown") {
              unknown += 1;
              unknownRows.push(p);
              await db
                .update(schema.products)
                .set({
                  status: p.status === "gone" ? "gone" : "unknown",
                  statusCheckedAt: now,
                  statusNote: result.note,
                })
                .where(eq(schema.products.id, p.id));
              return;
            }
            // Active: update price; an ended discount (price back at or
            // above the old price) clears the discount badge.
            let priceEur = p.priceEur;
            let oldPriceEur = p.oldPriceEur;
            let discountPct = p.discountPct;
            if (result.priceEur !== null && Math.abs(result.priceEur - p.priceEur) >= 0.01) {
              priceChanged += 1;
              priceEur = result.priceEur;
              if (oldPriceEur && priceEur < oldPriceEur) {
                discountPct = Math.round((1 - priceEur / oldPriceEur) * 100);
              } else {
                oldPriceEur = null;
                discountPct = null;
              }
            }
            await db
              .update(schema.products)
              .set({
                status: "active",
                statusCheckedAt: now,
                statusNote: "",
                priceEur,
                oldPriceEur,
                discountPct,
              })
              .where(eq(schema.products.id, p.id));
          }),
        );
      }
      const unchecked = all.filter((p) => !p.statusCheckedAt).length;
      // Pages the server cannot read (403/JS platforms) go to a browser
      // agent at most once a day: it re-checks price/discount/stock and
      // reports back through saveProducts / markProductsGone.
      if (unknownRows.length >= 20) {
        const lastSpawn = await getMeta(ctx, "last_verify_agent_at");
        const cooldownOver = !lastSpawn || Date.now() - Date.parse(lastSpawn) > 20 * 3600_000;
        if (cooldownOver) {
          const list = unknownRows
            .slice(0, 40)
            .map((p) => `- #${p.modelNo ?? "?"} ${p.brand} ${p.name} — ${p.store} — ახლანდელი ფასი ${p.priceEur} €${p.oldPriceEur ? ` (ძველი ${p.oldPriceEur} €)` : ""} — ${p.url}`)
            .join("\n");
          const message = `შენ ამოწმებ ფეხსაცმლის მოდელების მონიტორინგს შიდა საიტისთვის. ქვემოთ ჩამოთვლილი მოდელების გვერდები სერვერმა ვერ წაიკითხა (დაბლოკილია ან JS-ით იტვირთება). თითოეული გახსენი ბრაუზერში და შეამოწმე: ისევ იყიდება თუ არა, ახლანდელი ფასი ევროში და ფასდაკლება თუ გრძელდება.

${list}

რას აკეთებ შედეგის მიხედვით:
1. თუ მოდელი ისევ იყიდება და ფასი/ფასდაკლება შეიცვალა — გამოიძახე ამ Space-ის saveProducts action: slug "p-exsac-melebis-shida-saiti-parizidan", action "saveProducts", args: { products: [{ name, brand, store, category, priceEur, oldPriceEur (ან null თუ ფასდაკლება დასრულდა), url (ზუსტად იგივე ლინკი), imageUrl, color, sizes, heelHeightCm }] }. კატეგორია ერთ-ერთი: heels, boots, low, sport, open, ballet, other.
2. თუ მოდელი წაშლილია, ამოწურულია ან აღარ იყიდება — გამოიძახე markProductsGone action იმავე slug-ით: args: { urls: ["<ლინკი>"], note: "მაღაზიაში ამოწურულია" }.
3. თუ ფასი და ფასდაკლება უცვლელია — არაფერი არ გააკეთო ამ მოდელზე.
არ გამოიგონო ფასი: მხოლოდ გვერდზე ნანახი. ნომერი (#) არ იცვლება — ლინკით იპოვი მოდელს.`;
          try {
            await ctx.agent.spawnTask(message, { expectsAction: "markProductsGone" });
            await setMeta(ctx, "last_verify_agent_at", new Date().toISOString());
          } catch {
            // Monitoring continues server-side regardless.
          }
        }
      }
      await setMeta(ctx, "last_verify_at", new Date().toISOString());
      ctx.invalidateQueries();
      return {
        ok: true,
        message: `შემოწმდა ${checked} მოდელი: ფასი შეიცვალა ${priceChanged}-ს, ამოწურულად მოინიშნა ${markedGone}, ვერ შემოწმდა ${unknown}. მონიტორინგი ყოველ საათში გრძელდება.`,
        checked,
        priceChanged,
        markedGone,
        unknown,
        unchecked,
      };
    },
  }),

  markProductsGone: defineAction({
    description:
      "Marks models as removed/sold out after a verified store-page check (by product URL). They leave the catalog but keep their permanent number. Called by the monitoring agent for pages the server cannot read.",
    request: z.object({
      urls: z.array(z.string().trim().min(8).max(2000)).min(1).max(60),
      note: z.string().max(200).default("მაღაზიაში ამოწურულია"),
    }),
    response: z.object({ ok: z.boolean(), marked: z.number() }),
    async handler(ctx, args) {
      assertCanWrite(ctx);
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      let marked = 0;
      for (const url of args.urls) {
        const rows = await db
          .select({ id: schema.products.id })
          .from(schema.products)
          .where(eq(schema.products.url, url))
          .limit(1);
        if (!rows[0]) continue;
        await db
          .update(schema.products)
          .set({ status: "gone", statusCheckedAt: new Date(), statusNote: args.note })
          .where(eq(schema.products.id, rows[0].id));
        marked += 1;
      }
      ctx.invalidateQueries();
      return { ok: true, marked };
    },
  }),

  analyzeColors: defineAction({
    description:
      "Measures each model's dominant shoe colour from its photo pixels and stores the shares, so colour filtering/sorting follows what the shoe looks like even when the store-stated colour is wrong. Resumable; run until remaining is 0. New models are analysed automatically on save.",
    request: z.object({
      limit: z.number().int().min(1).max(900).default(360),
      force: z.boolean().default(false),
    }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      analyzed: z.number(),
      failed: z.number(),
      remaining: z.number(),
    }),
    async handler(ctx, args) {
      try {
        assertCanWrite(ctx);
      } catch {
        return { ok: false, message: "ფერების შემოწმება მხოლოდ მფლობელს შეუძლია.", analyzed: 0, failed: 0, remaining: 0 };
      }
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.products);
      const retryCutoff = Date.now() - 7 * 24 * 3600_000;
      const pending = all.filter(
        (p) =>
          p.imageUrl &&
          (args.force ||
            !p.photoColorShares ||
            (p.photoColorShares === "{}" && (!p.photoColorAt || p.photoColorAt.getTime() < retryCutoff))),
      );
      const batch = pending.slice(0, args.limit);
      let analyzed = 0;
      let failed = 0;
      const startedAt = Date.now();
      for (let i = 0; i < batch.length; i += 24) {
        if (Date.now() - startedAt > 100_000) break;
        const chunk = batch.slice(i, i + 24);
        await Promise.all(
          chunk.map(async (p) => {
            let shares = await analyzePhotoColor(p.imageUrl);
            let workingImageUrl = "";
            if (!shares) {
              // Some rows carry a product-page URL (or a CDN the proxy
              // cannot fetch) as imageUrl: take the page's main photo.
              for (const candidate of (await fetchPageImages(p.url)).slice(0, 4)) {
                shares = await analyzePhotoColor(candidate);
                if (shares) {
                  workingImageUrl = candidate;
                  break;
                }
              }
            }
            if (shares) analyzed += 1;
            else failed += 1;
            await db
              .update(schema.products)
              .set({
                photoColorShares: shares ? JSON.stringify(shares) : "{}",
                photoColorAt: new Date(),
                ...(workingImageUrl ? { imageUrl: workingImageUrl } : {}),
              })
              .where(eq(schema.products.id, p.id));
          }),
        );
      }
      const remaining = Math.max(0, pending.length - analyzed - failed);
      await setMeta(ctx, "last_color_analysis_at", new Date().toISOString());
      ctx.invalidateQueries();
      return {
        ok: true,
        message:
          remaining > 0
            ? `ფოტოთი ფერი შემოწმდა ${analyzed} მოდელს, კიდევ ${remaining} დარჩა — ავტომატიკა გააგრძელებს.`
            : `ყველა მოდელის ფერი ფოტოთი შემოწმებულია (${analyzed} ახლა). ფერების ფილტრი ფოტოს მიხედვით მუშაობს.`,
        analyzed,
        failed,
        remaining,
      };
    },
  }),

  repairImages: defineAction({
    description:
      "Normalizes stored product photos for sharing: re-downloads each old-style photo as a bounded 800px JPEG (metadata stripped), clears oversized photos that cannot be re-downloaded so the photo backfill re-adds them, deletes orphaned blobs, and fills heel height from model names. Resumable; run until remaining is 0.",
    request: z.object({
      limit: z.number().int().min(1).max(3000).default(600),
    }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      normalized: z.number(),
      failed: z.number(),
      cleared: z.number(),
      orphansDeleted: z.number(),
      heelFilled: z.number(),
      remaining: z.number(),
    }),
    async handler(ctx, args) {
      try {
        assertCanWrite(ctx);
      } catch {
        return {
          ok: false,
          message: "ფოტოების გასწორება მხოლოდ მფლობელს შეუძლია.",
          normalized: 0,
          failed: 0,
          cleared: 0,
          orphansDeleted: 0,
          heelFilled: 0,
          remaining: 0,
        };
      }
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const startedAt = Date.now();
      const all = await db.select().from(schema.products).orderBy(asc(schema.products.id));

      // Heel height from model names where the store states it.
      let heelFilled = 0;
      for (const p of all) {
        if (p.heelCm !== null) continue;
        const heel = parseHeelCm(p.name);
        if (heel === null) continue;
        await db
          .update(schema.products)
          .set({ heelCm: heel })
          .where(eq(schema.products.id, p.id));
        p.heelCm = heel;
        heelFilled += 1;
      }

      const refCount = new Map<string, number>();
      for (const p of all) {
        if (p.imageBlobKey) refCount.set(p.imageBlobKey, (refCount.get(p.imageBlobKey) ?? 0) + 1);
      }
      const releaseBlob = async (key: string | null) => {
        if (!key) return;
        const left = (refCount.get(key) ?? 1) - 1;
        refCount.set(key, left);
        if (left <= 0) await ctx.blobs.delete(key).catch(() => undefined);
      };

      let normalized = 0;
      let failed = 0;
      let cleared = 0;

      // Old-style photos with a source URL: re-download normalized.
      const cursor = parseInt((await getMeta(ctx, "repair_cursor")) ?? "0") || 0;
      const targets = all.filter(
        (p) => p.imageBlobKey && !p.imageBlobKey.startsWith("products/n/") && p.imageUrl,
      );
      const ordered = [
        ...targets.filter((p) => p.id > cursor),
        ...targets.filter((p) => p.id <= cursor),
      ].slice(0, args.limit);
      let lastId = cursor;
      for (let i = 0; i < ordered.length; i += 12) {
        if (Date.now() - startedAt > 540_000) break;
        const chunk = ordered.slice(i, i + 12);
        await Promise.all(
          chunk.map(async (p) => {
            const oldKey = p.imageBlobKey;
            // Some early rows stored a product-page URL as imageUrl;
            // fall back to the product page's own main photo.
            const key =
              (await fetchImageToBlob(ctx, p.imageUrl, p.url)) ??
              (await downloadProductImage(ctx, p.url, [])).blobKey;
            if (key) {
              await db
                .update(schema.products)
                .set({ imageBlobKey: key })
                .where(eq(schema.products.id, p.id));
              p.imageBlobKey = key;
              refCount.set(key, (refCount.get(key) ?? 0) + 1);
              await releaseBlob(oldKey);
              normalized += 1;
            } else {
              failed += 1;
              // Source unreachable: keep a bounded photo, clear an
              // oversized one so backfill re-adds it in bounded form.
              const head = oldKey ? await ctx.blobs.head(oldKey).catch(() => null) : null;
              if (!head || head.sizeBytes > MAX_IMAGE_BYTES) {
                await db
                  .update(schema.products)
                  .set({ imageBlobKey: null })
                  .where(eq(schema.products.id, p.id));
                p.imageBlobKey = null;
                await releaseBlob(oldKey);
                cleared += 1;
              }
            }
          }),
        );
        lastId = chunk[chunk.length - 1]?.id ?? lastId;
      }
      await setMeta(ctx, "repair_cursor", String(lastId));

      // Old-style photos without a source URL (agent-saved): keep when
      // bounded by size, clear when oversized so backfill replaces them.
      const noUrl = all.filter(
        (p) => p.imageBlobKey && !p.imageBlobKey.startsWith("products/n/") && !p.imageUrl,
      );
      for (const p of noUrl) {
        const head = p.imageBlobKey
          ? await ctx.blobs.head(p.imageBlobKey).catch(() => null)
          : null;
        if (!head || head.sizeBytes > MAX_IMAGE_BYTES) {
          const oldKey = p.imageBlobKey;
          await db
            .update(schema.products)
            .set({ imageBlobKey: null })
            .where(eq(schema.products.id, p.id));
          p.imageBlobKey = null;
          await releaseBlob(oldKey);
          cleared += 1;
        }
      }

      // Orphaned blobs (replaced/removed photos) older than two hours,
      // so a blob a running agent just stored is never deleted mid-save.
      let orphansDeleted = 0;
      try {
        const referenced = new Set(
          all.map((p) => p.imageBlobKey).filter((k): k is string => Boolean(k)),
        );
        const blobs = await ctx.blobs.list("products/");
        const cutoff = Date.now() - 2 * 3600_000;
        for (const b of blobs) {
          if (orphansDeleted >= 1000) break;
          if (referenced.has(b.key) || b.createdAtMs > cutoff) continue;
          await ctx.blobs.delete(b.key).catch(() => undefined);
          orphansDeleted += 1;
        }
      } catch {
        // Blob listing unavailable: normalization above still stands.
      }

      const remaining = all.filter(
        (p) => p.imageBlobKey && !p.imageBlobKey.startsWith("products/n/"),
      ).length;
      await setMeta(ctx, "last_repair_at", new Date().toISOString());
      if (normalized > 0 || cleared > 0) ctx.invalidateQueries();
      return {
        ok: true,
        message:
          remaining === 0
            ? `ყველა ფოტო გასწორდა: ნორმალიზდა ${normalized}, წაიშალა ზედმეტი ${orphansDeleted} ფაილი. ახლა გაზიარების სინქრონიზაცია კიდევ სცადე.`
            : `ნორმალიზდა ${normalized} ფოტო, ვერ ჩამოიტვირთა ${failed}, გასუფთავდა ${cleared}, წაიშალა ზედმეტი ${orphansDeleted} ფაილი. დარჩა გასასწორებელი ${remaining} — ავტომატიკა გააგრძელებს.`,
        normalized,
        failed,
        cleared,
        orphansDeleted,
        heelFilled,
        remaining,
      };
    },
  }),

  markStoreChecked: defineAction({
    description: "Marks a store as checked in this refresh round, saving its official website, the total model count seen on its listings and a note. Called by the catalog refresh agent.",
    request: z.object({
      name: z.string().trim().min(1).max(160),
      website: z.string().trim().max(500).default(""),
      note: z.string().max(500).default(""),
      siteTotal: z.number().int().min(0).max(100000).nullable().default(null),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      assertCanWrite(ctx);
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.stores).where(eq(schema.stores.name, args.name)).limit(1);
      const store = rows[0];
      if (!store) return { ok: false };
      await db
        .update(schema.stores)
        .set({
          checkedAt: new Date(),
          checkNote: args.note,
          website: args.website || store.website,
          siteTotal: args.siteTotal ?? store.siteTotal,
          claimedAt: null,
        })
        .where(eq(schema.stores.id, store.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  removeProducts: defineAction({
    description: "Removes models verified as no longer sold. Called by the catalog refresh agent.",
    request: z.object({ urls: z.array(z.string().max(2000)).min(1).max(200) }),
    response: z.object({ removed: z.number() }),
    async handler(ctx, args) {
      assertCanWrite(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.products.id, imageBlobKey: schema.products.imageBlobKey })
        .from(schema.products)
        .where(inArray(schema.products.url, args.urls));
      if (existing.length > 0) {
        await db.delete(schema.products).where(inArray(schema.products.url, args.urls));
        // Delete the removed models' photos unless another model uses
        // the same blob, so orphans never accumulate again.
        const keys = [...new Set(existing.map((p) => p.imageBlobKey).filter(Boolean))];
        for (const key of keys) {
          if (!key) continue;
          const stillUsed = await db
            .select({ id: schema.products.id })
            .from(schema.products)
            .where(eq(schema.products.imageBlobKey, key))
            .limit(1);
          if (stillUsed.length === 0) await ctx.blobs.delete(key).catch(() => undefined);
        }
      }
      ctx.invalidateQueries();
      return { removed: existing.length };
    },
  }),
} satisfies ActionsModule;
