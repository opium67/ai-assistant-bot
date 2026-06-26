import { extractIkeaArticle } from "./ikea-help.js";

const IKEA_SEARCH_API = "https://sik.search.blue.cdtapps.com/pl/pl/search-result-page";
const USER_AGENT = "GrandisGroupBot/1.0 (Telegram; ikea.com/pl lookup)";

const IKEA_SERIES_RE =
  /\b(?:billy|pax|malm|kallax|best[aå]|hemnes|ektorp|brimnes|ivar|micke|lack|po[aä]ng|markus|alex|trofast|stuva|platsa|metod|enhet|nordli|slakt|tarva|nordmyra|bolmen|ostano|eket|baggebo|id[aå]sen|havsta|kullen|komplement|oxberg|utrusta|sinnerlig|friheten|vilmar|kivik|söderhamn|soderhamn|klippan|strandmon|ekebol|nymåne|nymane|snidad|bl[aå]haj|blahaj)\b/i;

interface IkeaSalesPrice {
  currencyCode?: string;
  numeral?: number;
  current?: {
    wholeNumber?: string;
    decimals?: string;
    separator?: string;
    suffix?: string;
  };
  tagText?: string;
}

interface IkeaApiProduct {
  name?: string;
  typeName?: string;
  validDesignText?: string;
  itemMeasureReferenceText?: string;
  pipUrl?: string;
  itemNo?: string;
  salesPrice?: IkeaSalesPrice;
  mainImageAlt?: string;
  tag?: string;
}

export interface IkeaSiteProduct {
  name: string;
  typeName: string;
  design: string | null;
  dimensions: string | null;
  price: string | null;
  currency: string;
  priceTag: string | null;
  url: string;
  itemNo: string;
  imageAlt: string | null;
}

export interface IkeaSiteSearchResult {
  query: string;
  searchPhrase: string;
  products: IkeaSiteProduct[];
  relatedSearches: string[];
}

function formatSalesPrice(price?: IkeaSalesPrice): { text: string | null; currency: string } {
  if (!price) return { text: null, currency: "PLN" };
  const currency = price.currencyCode ?? "PLN";

  if (typeof price.numeral === "number" && price.numeral > 0) {
    const cur = price.current;
    if (cur?.decimals) {
      return { text: `${cur.wholeNumber ?? price.numeral}${cur.separator ?? "."}${cur.decimals}`, currency };
    }
    const suffix = cur?.suffix ?? ",-";
    return { text: `${price.numeral}${suffix.replace(/,-$/, "")}`, currency };
  }

  if (price.current?.wholeNumber) {
    const w = price.current.wholeNumber;
    const d = price.current.decimals;
    const sep = price.current.separator ?? "";
    return { text: d ? `${w}${sep}${d}` : w, currency };
  }

  return { text: null, currency };
}

function mapApiProduct(raw: IkeaApiProduct): IkeaSiteProduct | null {
  if (!raw.pipUrl || !raw.name) return null;
  const { text: price, currency } = formatSalesPrice(raw.salesPrice);

  return {
    name: raw.name,
    typeName: raw.typeName ?? "Produkt",
    design: raw.validDesignText ?? null,
    dimensions: raw.itemMeasureReferenceText ?? null,
    price,
    currency,
    priceTag: raw.salesPrice?.tagText ?? null,
    url: raw.pipUrl,
    itemNo: String(raw.itemNo ?? ""),
    imageAlt: raw.mainImageAlt ?? null,
  };
}

export function extractIkeaSearchQuery(userQuery: string): string {
  let q = userQuery.trim();

  q = q
    .replace(
      /^(?:найди|поищи|подбери|посоветуй|покажи|ищи|уточни|что\s+есть|что\s+есть\s+в)\s+(?:мне\s+)?/i,
      ""
    )
    .replace(/^(?:в\s+)?(?:ikea|икеа)(?:\s+poland|\s+polska|\s+pl)?\s*/i, "")
    .replace(/\s+(?:в|на)\s+(?:ikea|икеа)(?:\s+poland|\s+polska|\s+pl)?\s*$/i, "")
    .replace(/\s+(?:ikea|икеа|poland|polska|pl)\s*$/i, "")
    .replace(/^(?:товар|мебель|коллекци[яю]|серию)\s+/i, "")
    .trim();

  const article = extractIkeaArticle(q);
  if (article) return article.replace(/\./g, "");

  return q || userQuery.trim();
}

export function looksLikeIkeaProductQuery(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (/ikea|икеа|ikea\.com/i.test(t)) return true;
  if (extractIkeaArticle(text)) return true;
  if (IKEA_SERIES_RE.test(t)) return true;
  if (
    /(?:найди|поищи|подбери|покажи|цена|стоит|сколько|есть\s+ли|наличи)/i.test(t) &&
    /(?:мебел|диван|кухн|шкаф|кроват|стол|стул|комод|полк|regał|sofa|szafa)/i.test(t)
  ) {
    return true;
  }
  return false;
}

export async function searchIkeaPlSite(
  userQuery: string,
  size = 8
): Promise<IkeaSiteSearchResult | null> {
  const query = extractIkeaSearchQuery(userQuery);
  if (!query || query.length < 2) return null;

  const url = `${IKEA_SEARCH_API}?size=${size}&types=PRODUCT&q=${encodeURIComponent(query)}`;

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      console.error(`ikea-site-api: HTTP ${res.status} for "${query}"`);
      return null;
    }

    const data = (await res.json()) as {
      searchResultPage?: {
        searchPhrase?: string;
        relatedSearches?: Array<{ text?: string }>;
        products?: {
          main?: { items?: Array<{ product?: IkeaApiProduct }> };
          secondary?: { items?: Array<{ product?: IkeaApiProduct }> };
        };
      };
    };

    const page = data.searchResultPage;
    if (!page) return null;

    const rawItems = [
      ...(page.products?.main?.items ?? []),
      ...(page.products?.secondary?.items ?? []),
    ];

    const seen = new Set<string>();
    const products: IkeaSiteProduct[] = [];

    for (const item of rawItems) {
      const mapped = mapApiProduct(item.product ?? {});
      if (!mapped) continue;
      const key = mapped.itemNo || mapped.url;
      if (seen.has(key)) continue;
      seen.add(key);
      products.push(mapped);
      if (products.length >= size) break;
    }

    if (products.length === 0) return null;

    return {
      query: userQuery,
      searchPhrase: page.searchPhrase ?? query,
      products,
      relatedSearches: (page.relatedSearches ?? [])
        .map((r) => r.text?.trim())
        .filter((t): t is string => Boolean(t))
        .slice(0, 5),
    };
  } catch (error) {
    console.error("ikea-site-api failed:", error);
    return null;
  }
}

export function formatIkeaSiteProductLine(product: IkeaSiteProduct, index: number): string {
  const parts = [product.typeName];
  if (product.design) parts.push(product.design);
  if (product.dimensions) parts.push(product.dimensions);

  const lines = [`${index}. ${product.name} — ${parts.join(", ")}`];
  if (product.price) {
    const tag = product.priceTag ? ` (${product.priceTag})` : "";
    lines.push(`   💰 ${product.price} ${product.currency}${tag}`);
  }
  if (product.itemNo) lines.push(`   📦 арт. ${product.itemNo}`);
  lines.push(`   ${product.url}`);
  return lines.join("\n");
}

export function formatIkeaSiteBlock(result: IkeaSiteSearchResult): string {
  const lines = [
    `📦 С сайта ikea.com/pl (${result.products.length} шт., запрос: «${result.searchPhrase}»):`,
    "",
  ];

  for (const [i, product] of result.products.entries()) {
    lines.push(formatIkeaSiteProductLine(product, i + 1));
    lines.push("");
  }

  if (result.relatedSearches.length > 0) {
    lines.push(`💡 Похожие запросы: ${result.relatedSearches.join(", ")}`);
    lines.push("");
  }

  return lines.join("\n").trim();
}