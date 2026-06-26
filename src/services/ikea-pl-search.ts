import type { SearchHit, WebSearchResult } from "./web-search.js";
import { searchWeb } from "./web-search.js";
import { extractIkeaArticle, extractIkeaUrl } from "./ikea-help.js";
import {
  formatIkeaSiteBlock,
  looksLikeIkeaProductQuery,
  searchIkeaPlSite,
  type IkeaSiteProduct,
  type IkeaSiteSearchResult,
} from "./ikea-site-api.js";

export interface IkeaPlSearchData {
  query: string;
  site: IkeaSiteSearchResult | null;
  web: WebSearchResult | null;
}

function normalizeIkeaSearchData(
  data: IkeaPlSearchData | WebSearchResult | null,
  query: string
): IkeaPlSearchData {
  if (!data) return { query, site: null, web: null };
  if ("site" in data && "web" in data) return data;
  return { query, site: null, web: data };
}

function ikeaProductToHit(product: IkeaSiteProduct): SearchHit {
  const details = [product.typeName, product.design, product.dimensions]
    .filter(Boolean)
    .join(", ");
  const priceLine = product.price ? `Цена: ${product.price} ${product.currency}. ` : "";
  return {
    title: `${product.name} — ${product.typeName}`,
    snippet: `${priceLine}${details}. Артикул ${product.itemNo}.`.trim(),
    url: product.url,
    source: "ikea.com/pl",
  };
}

interface IkeaDirectLink {
  label: string;
  url: string;
}

const IKEA_PL_BASE = "https://www.ikea.com/pl/pl";

const IKEA_DIRECT_LINKS: IkeaDirectLink[] = [
  { label: "Главная IKEA Polska", url: `${IKEA_PL_BASE}/` },
  { label: "Новинки (Nowości)", url: `${IKEA_PL_BASE}/new/` },
  { label: "Популярное / поиск bestseller", url: `${IKEA_PL_BASE}/search/?q=bestseller` },
  { label: "Диваны и кресла", url: `${IKEA_PL_BASE}/cat/sofy-i-fotele-st298/` },
  { label: "Кухни", url: `${IKEA_PL_BASE}/cat/kuchnie-ke001/` },
  { label: "Шкафы PAX / гардеробные", url: `${IKEA_PL_BASE}/cat/szafy-i-szafki-do-przechowywania-st001/` },
  { label: "Кровати", url: `${IKEA_PL_BASE}/cat/lozka-beds/` },
  { label: "Столы и стулья", url: `${IKEA_PL_BASE}/cat/stoly-i-krzesla-fu004/` },
  { label: "Хранение (KALLAX, BESTÅ)", url: `${IKEA_PL_BASE}/cat/przechowywanie-st001/` },
];

export function looksLikeIkeaPlQuery(text: string): boolean {
  if (looksLikeIkeaProductQuery(text)) return true;

  const t = text.toLowerCase().trim();
  return (
    /(?:популярн|новинк|хит|тренд|бестселлер|рекоменду|подбери|посоветуй|что\s+(?:взять|купить)|актуальн|сейчас)/i.test(
      t
    ) && /(?:мебел|диван|кухн|шкаф|кроват|стол|стул|комод|ikea|икеа)/i.test(t)
  );
}

export function hasIkeaArticleOrUrl(text: string): boolean {
  return Boolean(extractIkeaUrl(text) || extractIkeaArticle(text));
}

export function buildIkeaSearchQueries(userQuery: string): string[] {
  const base = userQuery
    .replace(/^(?:найди|поищи|уточни)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  return [
    `site:ikea.com/pl ${base}`,
    `ikea polska ${base} meble popularne`,
    `ikea.com/pl ${base} bestseller`,
  ];
}

export function pickIkeaDirectLinks(userQuery: string): IkeaDirectLink[] {
  const t = userQuery.toLowerCase();
  const picked: IkeaDirectLink[] = [
    { label: "Главная IKEA Polska", url: `${IKEA_PL_BASE}/` },
  ];

  if (/новинк|nowości|new/i.test(t)) {
    picked.push({ label: "Новинки IKEA PL", url: `${IKEA_PL_BASE}/new/` });
  }

  if (/популярн|popular|хит|bestseller|тренд|najczęściej/i.test(t)) {
    picked.push({
      label: "Популярные товары (поиск)",
      url: `${IKEA_PL_BASE}/search/?q=bestseller`,
    });
  }

  if (/диван|sofa|fotel/i.test(t)) {
    picked.push({ label: "Диваны", url: `${IKEA_PL_BASE}/cat/sofy-i-fotele-st298/` });
  }
  if (/кухн|kuchni/i.test(t)) {
    picked.push({ label: "Кухни", url: `${IKEA_PL_BASE}/cat/kuchnie-ke001/` });
  }
  if (/шкаф|szaf|pax|гардероб/i.test(t)) {
    picked.push({
      label: "Шкафы и хранение",
      url: `${IKEA_PL_BASE}/cat/szafy-i-szafki-do-przechowywania-st001/`,
    });
  }
  if (/кроват|łóżk|lozk/i.test(t)) {
    picked.push({ label: "Кровати", url: `${IKEA_PL_BASE}/cat/lozka-beds/` });
  }
  if (/стол|stół|krzes/i.test(t)) {
    picked.push({ label: "Столы и стулья", url: `${IKEA_PL_BASE}/cat/stoly-i-krzesla-fu004/` });
  }

  if (picked.length < 4) {
    for (const link of IKEA_DIRECT_LINKS) {
      if (picked.some((p) => p.url === link.url)) continue;
      picked.push(link);
      if (picked.length >= 5) break;
    }
  }

  const seen = new Set<string>();
  return picked.filter((l) => {
    if (seen.has(l.url)) return false;
    seen.add(l.url);
    return true;
  });
}

export function resolveIkeaHitUrl(hit: SearchHit): string | null {
  if (hit.url?.includes("ikea.com")) return hit.url;

  const text = `${hit.title} ${hit.snippet} ${hit.url ?? ""}`.toLowerCase();

  const fromSnippet = hit.snippet.match(/https?:\/\/(?:www\.)?ikea\.com\/pl\/[^\s"'<>]+/i);
  if (fromSnippet?.[0]) return fromSnippet[0];

  if (/nowości|новинк|new product/i.test(text)) return `${IKEA_PL_BASE}/new/`;
  if (/najczęściej|bestseller|popular|популярн/i.test(text)) {
    return `${IKEA_PL_BASE}/search/?q=bestseller`;
  }
  if (/sofa|диван|fotel/i.test(text)) return `${IKEA_PL_BASE}/cat/sofy-i-fotele-st298/`;
  if (/kuchni|кухн/i.test(text)) return `${IKEA_PL_BASE}/cat/kuchnie-ke001/`;
  if (/pax|szaf|шкаф/i.test(text)) {
    return `${IKEA_PL_BASE}/cat/szafy-i-szafki-do-przechowywania-st001/`;
  }
  if (/malm|kallax|billy|hemnes|bestå/i.test(text)) {
    return `${IKEA_PL_BASE}/search/?q=${encodeURIComponent(hit.title.slice(0, 40))}`;
  }

  return hit.url ?? null;
}

export function enrichIkeaSearch(search: WebSearchResult): WebSearchResult {
  return {
    ...search,
    hits: search.hits.map((hit) => ({
      ...hit,
      url: resolveIkeaHitUrl(hit) ?? hit.url,
    })),
  };
}

export function buildIkeaAnalysisContext(
  userQuery: string,
  search?: IkeaPlSearchData | WebSearchResult | null
): string {
  const data = normalizeIkeaSearchData(search ?? null, userQuery);
  const siteBlock = data.site ? formatIkeaSiteBlock(data.site) : "Товары с ikea.com/pl не получены.";

  const hits = data.web?.hits ?? [];
  const webBlock =
    hits.length > 0
      ? hits
          .map((h, i) => {
            const url = resolveIkeaHitUrl(h);
            const urlLine = url ? `\nСсылка: ${url}` : "";
            return `${i + 1}. [${h.source}] ${h.title}${urlLine}\n${h.snippet}`;
          })
          .join("\n\n")
      : "Дополнительных веб-результатов нет.";

  const directLinks = pickIkeaDirectLinks(userQuery)
    .map((l) => `- ${l.label}: ${l.url}`)
    .join("\n");

  return `

[РЕЖИМ: АНАЛИТИК IKEA POLAND (ikea.com/pl) для Grandis Group]

Запрос пользователя: ${userQuery}

Прямые ссылки ikea.com/pl:
${directLinks}

Товары с ikea.com/pl (API, актуальные цены):
${siteBlock}

Дополнительный веб-поиск:
${webBlock}

ОБЯЗАТЕЛЬНО:
1. Опирайся на список товаров с ikea.com/pl выше — цены и ссылки уже реальные.
2. Дай КОНКРЕТНЫЙ список с рекомендациями — что взять и почему.
3. Для КАЖДОГО пункта сохрани ссылку https://www.ikea.com/pl/pl/... из данных выше.
4. Цены PLN НЕ выдумывай — только из блока ikea.com/pl.
5. В конце: фраза для поста клиенту Grandis Group.

ЗАПРЕЩЕНО: «читаю контекст», «сейчас ищу» — только готовый ответ со ссылками.`;
}

export function looksLikeMetaIkeaReply(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (t.length < 40) {
    return /^(?:читаю|ищу|запомнил|разбираюсь|обрабатываю|сейчас)/i.test(t);
  }
  return (
    /читаю\s+(?:полный\s+)?контекст/i.test(t) ||
    (/данные\s+поиска/i.test(t) && t.length < 120) ||
    (/запомнил\s+ответ/i.test(t) && !/https?:\/\//i.test(text))
  );
}

async function fetchIkeaWebSearch(userQuery: string): Promise<WebSearchResult | null> {
  const queries = buildIkeaSearchQueries(userQuery);
  const mergedHits: WebSearchResult["hits"] = [];
  const sources = new Set<string>();

  for (const q of queries) {
    const result = await searchWeb(q);
    if (!result) continue;
    for (const hit of result.hits) {
      mergedHits.push(hit);
      sources.add(hit.source);
    }
    if (mergedHits.length >= 8) break;
  }

  if (mergedHits.length === 0) {
    const fallback = await searchWeb(`ikea.com/pl ${userQuery}`);
    if (!fallback) return null;
    return enrichIkeaSearch(fallback);
  }

  const seen = new Set<string>();
  const unique = mergedHits.filter((h) => {
    const key = `${h.title}|${h.snippet.slice(0, 60)}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => scoreIkeaHit(b) - scoreIkeaHit(a));

  return enrichIkeaSearch({
    query: userQuery,
    hits: unique.slice(0, 6),
    sources: [...sources],
  });
}

/** Поиск IKEA: сначала живой каталог ikea.com/pl, затем веб как запасной вариант. */
export async function fetchIkeaPlSearch(userQuery: string): Promise<IkeaPlSearchData> {
  const [site, web] = await Promise.all([
    searchIkeaPlSite(userQuery),
    fetchIkeaWebSearch(userQuery),
  ]);

  if (site) {
    console.log(
      `ikea-site: "${userQuery}" → ${site.products.length} products (phrase: ${site.searchPhrase})`
    );
  }

  return { query: userQuery, site, web };
}

export function ikeaSearchToWebResult(data: IkeaPlSearchData): WebSearchResult | null {
  const hits: SearchHit[] = [];

  if (data.site) {
    for (const product of data.site.products) {
      hits.push(ikeaProductToHit(product));
    }
  }

  if (data.web) {
    for (const hit of data.web.hits) {
      if (hit.source === "ikea.com/pl") continue;
      hits.push(hit);
    }
  }

  if (hits.length === 0) return null;

  const sources = [...new Set(hits.map((h) => h.source))];
  return { query: data.query, hits: hits.slice(0, 8), sources };
}

function scoreIkeaHit(hit: { title: string; snippet: string; url?: string }): number {
  const text = `${hit.title} ${hit.snippet} ${hit.url ?? ""}`.toLowerCase();
  let score = 0;
  if (/ikea\.com\/pl/.test(text)) score += 100;
  if (/ikea\.com/.test(text)) score += 50;
  if (/meble|sofa|szafa|kuchnia|popular|bestseller|nowości/i.test(text)) score += 30;
  if (/malm|pax|billy|kallax|hemnes|bestå/i.test(text)) score += 20;
  return score;
}

export function formatIkeaLinkedReply(
  userQuery: string,
  search: IkeaPlSearchData | WebSearchResult | null,
  options: { analysis?: string; grokUnavailable?: boolean } = {}
): string {
  const data = normalizeIkeaSearchData(search, userQuery);
  const lines = [`🛋 IKEA Poland — «${userQuery}»`, ""];

  if (data.site?.products.length) {
    lines.push(formatIkeaSiteBlock(data.site));
    lines.push("");
  } else {
    lines.push("⚠️ На ikea.com/pl по этому запросу ничего не нашёл.");
    lines.push(`Попробуй точнее: название серии (BILLY, PAX) или артикул.`);
    lines.push("");
  }

  const directLinks = pickIkeaDirectLinks(userQuery);
  lines.push("📎 Разделы ikea.com/pl:");
  for (const link of directLinks.slice(0, 4)) {
    lines.push(`• ${link.label}`);
    lines.push(link.url);
  }
  lines.push("");

  const webHits = (data.web?.hits ?? []).filter((h) => h.source !== "ikea.com/pl");
  if (webHits.length > 0) {
    lines.push("🔍 Дополнительно из интернета:");
    for (const [i, hit] of webHits.slice(0, 3).entries()) {
      const url = resolveIkeaHitUrl(hit);
      const snippet =
        hit.snippet.length > 160 ? `${hit.snippet.slice(0, 157)}...` : hit.snippet;
      lines.push(`${i + 1}. ${hit.title}`);
      if (url) lines.push(url);
      lines.push(snippet);
      lines.push("");
    }
  }

  const analysis = options.analysis?.trim();
  if (analysis && !looksLikeMetaIkeaReply(analysis)) {
    lines.push("💡 Рекомендации:");
    lines.push(analysis);
    lines.push("");
  }

  if (options.grokUnavailable) {
    lines.push("⚠️ Grok временно недоступен — ссылки и данные поиска выше актуальны.");
    lines.push("");
  }

  lines.push(
    "Цены — с ikea.com/pl на момент запроса. Доставку в Беларусь посчитает менеджер Grandis Group.",
    "Пришли артикул или ссылку — сделаю текст для клиента. Отслеживать цену: /watch"
  );

  return lines.join("\n");
}

/** @deprecated use formatIkeaLinkedReply */
export function formatIkeaFallbackReply(
  userQuery: string,
  search: WebSearchResult,
  grokUnavailable = false
): string {
  return formatIkeaLinkedReply(userQuery, search, { grokUnavailable });
}