export interface SearchHit {
  title: string;
  snippet: string;
  url?: string;
  source: string;
}

export interface WebSearchResult {
  query: string;
  hits: SearchHit[];
  sources: string[];
}

import {
  fetchNbrbRates,
  looksLikeCurrencyQuery,
  parseCurrencyCodes,
  currencyToSearchHit,
} from "./currency.js";
import {
  looksLikeWeatherQuery,
  resolveWeatherFromQuery,
  weatherToSearchHit,
} from "./weather.js";

const USER_AGENT = "GrandisGroupBot/1.0 (Telegram assistant)";

export function parseWebSearchRequest(text: string): string | null {
  const trimmed = text.trim();

  const patterns = [
    /^(?:уточни|найди|поищи|загугли|погугли|проверь|узнай)\s+(?:в\s+)?(?:интернет[е]?|сети|онлайн|вебе?)[:\s,]+(.+)/i,
    /^(?:уточни|найди|поищи)\s+(.+?)\s+в\s+интернет/i,
    /^(?:найди|поищи|загугли|погугли)\s+(.+)/i,
    /^(?:search|google)\s+(.+)/i,
    /^(?:уточни|найди|поищи)\s+в\s+интернет[е]?\s+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match?.[1]?.trim()) return match[1].trim();
  }

  return null;
}

export function looksLikeExplicitWebSearch(text: string): boolean {
  return parseWebSearchRequest(text) !== null;
}

export function looksLikeSkipWebSearch(text: string): boolean {
  const t = text.trim();
  if (looksLikeTimeSensitive(t)) return false;
  if (looksLikeWeatherQuery(t) || looksLikeCurrencyQuery(t)) return false;
  if (t.length < 4) return true;

  if (
    /^(?:привет|здравств|спасибо|благодар|пока|до\s+свидан|хай|hello|hi)\b/i.test(t)
  ) {
    return true;
  }

  if (
    /^(?:напиши|составь|придумай|сгенерируй|сделай\s+текст|переведи|перефразируй|отредактируй|улучши\s+текст|помоги\s+с\s+текст)/i.test(
      t
    ) &&
    !looksLikeTimeSensitive(t)
  ) {
    return true;
  }

  if (/^(?:запомни|выучи|обучи)\b/i.test(t)) return true;

  return false;
}

export function looksLikeTimeSensitive(text: string): boolean {
  return /сегодня|сейчас|актуальн|последн|текущ|на\s+данный\s+момент|202[4-9]|курс|цена|стоимость|погода|новост/i.test(
    text
  );
}

export function looksLikeNeedsWebSearch(text: string): boolean {
  if (looksLikeSkipWebSearch(text)) return false;
  if (/ikea|икеа|ikea\.com/i.test(text)) return true;
  if (looksLikeWeatherQuery(text)) return true;
  if (looksLikeCurrencyQuery(text)) return true;
  if (looksLikeExplicitWebSearch(text)) return true;
  if (/(?:в\s+)?интернет[е]?|онлайн|в\s+сети/i.test(text)) return true;
  if (looksLikeTimeSensitive(text)) return true;

  const t = text.trim();
  if (t.length < 8) return false;

  return /^(?:какой|какая|какие|когда|где|кто|сколько|почему|зачем|как\s+работает|что\s+такое|есть\s+ли|работает\s+ли|открыт|закрыт|расписание|адрес|телефон|сайт)/i.test(
    t
  );
}

export function shouldProactiveWebSearch(text: string): boolean {
  if (!looksLikeNeedsWebSearch(text)) return false;
  const t = text.trim();
  if (/^(?:напиши|составь|придумай|сгенерируй|переведи|отредактируй|улучши)/i.test(t)) {
    return false;
  }
  return true;
}

export function responseNeedsWebSearch(reply: string): boolean {
  const lower = reply.toLowerCase();
  if (/📚\s*запомнил/i.test(lower)) return false;
  if (lower.length < 30 && /^(?:да|нет|ок|хорошо)\b/.test(lower)) return false;

  return (
    /не знаю|не могу (?:точно )?ответить|не уверен|нет (?:точной |достоверной |актуальной )?информации|не располагаю|не имею данных|затрудняюсь|рекомендую уточнить|не нашёл|не нашел|нет данных|обратитесь к|уточните у|проверьте на|могу ошибаться|на момент обучения|данные могут быть устаревш/i.test(
      lower
    ) ||
    /(?:сейчас|сначала|дайте|позвольте).{0,25}(?:поищу|ищу|проверю|уточню|загляну).{0,35}(?:интернет|сети|онлайн|сайт)/i.test(
      lower
    ) ||
    /(?:поищу|проверю|уточню|загляну).{0,35}(?:интернет|сети|онлайн|сайт)/i.test(
      lower
    ) ||
    /не имею доступа к актуальн/i.test(lower) ||
    /не\s+(?:имею|могу)\s+(?:доступ|узнать|сказать).{0,20}погод/i.test(lower) ||
    /погод.{0,20}(?:не\s+знаю|затрудняюсь|не\s+могу)/i.test(lower)
  );
}

function decodeHtml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function decodeDdgUrl(href: string): string | undefined {
  try {
    const match = href.match(/uddg=([^&]+)/);
    if (match) return decodeURIComponent(match[1]);
    if (href.startsWith("//")) return `https:${href}`;
    return href;
  } catch {
    return href;
  }
}

async function searchNbrbRates(query: string): Promise<SearchHit[]> {
  if (!looksLikeCurrencyQuery(query)) return [];
  const rates = await fetchNbrbRates(parseCurrencyCodes(query));
  return rates.map(currencyToSearchHit);
}

async function searchWikipedia(query: string): Promise<SearchHit[]> {
  const url =
    "https://ru.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=" +
    encodeURIComponent(query) +
    "&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exsentences=5&format=json&gsrlimit=3";

  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) return [];

  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        { title?: string; extract?: string; fullurl?: string }
      >;
    };
  };

  const hits: SearchHit[] = [];
  for (const page of Object.values(data.query?.pages ?? {})) {
    if (!page.extract?.trim()) continue;
    hits.push({
      title: page.title ?? "Wikipedia",
      snippet: page.extract.trim(),
      url: page.fullurl,
      source: "Wikipedia",
    });
  }

  return hits;
}

async function searchDuckDuckGoLite(query: string): Promise<SearchHit[]> {
  const res = await fetch(
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
    {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (!res.ok) return [];

  const html = await res.text();
  const hits: SearchHit[] = [];

  const linkRegex =
    /<a[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/gi;
  const links = [...html.matchAll(linkRegex)];

  const snippetRegex =
    /<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;
  const snippets = [...html.matchAll(snippetRegex)];

  const hrefRegex = /href=['"]([^'"]+)['"]/i;

  for (let i = 0; i < Math.min(links.length, snippets.length, 5); i++) {
    const linkTag = links[i][0];
    const hrefMatch = linkTag.match(hrefRegex);
    const title = decodeHtml(links[i][1].replace(/<[^>]+>/g, "").trim());
    const snippet = decodeHtml(snippets[i][1].replace(/<[^>]+>/g, " ").trim());
    if (snippet.length < 15) continue;

    hits.push({
      title: title || `Результат ${i + 1}`,
      snippet,
      url: hrefMatch ? decodeDdgUrl(hrefMatch[1]) : undefined,
      source: "DuckDuckGo",
    });
  }

  return hits;
}

async function searchDuckDuckGoApi(query: string): Promise<SearchHit[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&skip_disambig=1`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) return [];

  const data = (await res.json()) as {
    AbstractText?: string;
    Heading?: string;
    AbstractURL?: string;
    RelatedTopics?: Array<{ Text?: string; Topics?: Array<{ Text?: string }> }>;
  };

  const hits: SearchHit[] = [];

  if (data.AbstractText?.trim()) {
    hits.push({
      title: data.Heading ?? "DuckDuckGo",
      snippet: data.AbstractText.trim(),
      url: data.AbstractURL,
      source: "DuckDuckGo",
    });
  }

  for (const topic of data.RelatedTopics ?? []) {
    if (topic.Text?.trim()) {
      hits.push({
        title: "Связанное",
        snippet: topic.Text.trim(),
        source: "DuckDuckGo",
      });
    }
    for (const sub of topic.Topics ?? []) {
      if (sub.Text?.trim()) {
        hits.push({
          title: "Связанное",
          snippet: sub.Text.trim(),
          source: "DuckDuckGo",
        });
      }
    }
    if (hits.length >= 5) break;
  }

  return hits;
}

function dedupeHits(hits: SearchHit[]): SearchHit[] {
  const seen = new Set<string>();
  const out: SearchHit[] = [];

  for (const hit of hits) {
    const key = `${hit.title}|${hit.snippet.slice(0, 80)}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
    if (out.length >= 5) break;
  }

  return out;
}

function prioritizeHits(hits: SearchHit[], query: string): SearchHit[] {
  const q = query.toLowerCase();
  const score = (hit: SearchHit): number => {
    let s = 0;
    const text = `${hit.title} ${hit.snippet}`.toLowerCase();
    if (hit.source === "wttr.in") s += 120;
    if (hit.source === "НБРБ") s += 100;
    if (hit.source === "DuckDuckGo") s += 50;
    if (/погод/.test(q) && /погод|°|градус|ветер|дожд/.test(text)) s += 40;
    if (hit.source === "Wikipedia") s -= 10;
    if (/курс|цена|стоимость|сегодня|актуальн/.test(q) && /курс|цена|сегодня|банк|нбрб/.test(text)) {
      s += 30;
    }
    if (/курс|доллар|евро/.test(q) && /курс|доллар|евро|byn/.test(text)) s += 20;
    if (/ikea|икеа|meble|мебел/i.test(q) && /ikea\.com\/pl|ikea\.com/i.test(text)) s += 80;
    if (/ikea|икеа|meble|мебел/i.test(q) && /malta|pax|billy|malm|kallax|sofa|szafa/i.test(text)) {
      s += 25;
    }
    return s;
  };

  return [...hits].sort((a, b) => score(b) - score(a));
}

export async function searchWeb(query: string): Promise<WebSearchResult | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  try {
    const weatherData = looksLikeWeatherQuery(trimmed)
      ? await resolveWeatherFromQuery(trimmed)
      : null;
    const weatherHits = weatherData ? [weatherToSearchHit(weatherData)] : [];

    const [nbrb, wiki, ddgLite, ddgApi] = await Promise.all([
      searchNbrbRates(trimmed),
      searchWikipedia(trimmed),
      searchDuckDuckGoLite(trimmed),
      searchDuckDuckGoApi(trimmed),
    ]);

    const hits = prioritizeHits(
      dedupeHits([...weatherHits, ...nbrb, ...ddgApi, ...ddgLite, ...wiki]),
      trimmed
    );
    if (hits.length === 0) return null;

    const sources = [...new Set(hits.map((h) => h.source))];
    console.log(`searchWeb "${trimmed}": ${hits.length} hits (${sources.join(", ")})`);
    return { query: trimmed, hits, sources };
  } catch (error) {
    console.error("searchWeb failed:", error);
    return null;
  }
}

export function formatWebContext(result: WebSearchResult): string {
  return result.hits
    .map((h, i) => `${i + 1}. [${h.source}] ${h.title}\n${h.snippet}`)
    .join("\n\n");
}

export function formatFallbackAnswer(result: WebSearchResult): string {
  const top = result.hits.slice(0, 3);
  const lines = top.map((h, i) => {
    const snippet =
      h.snippet.length > 200 ? h.snippet.slice(0, 197) + "..." : h.snippet;
    const url = h.url ? `\n🔗 ${h.url}` : "";
    return `${i + 1}. ${h.title}: ${snippet}${url}`;
  });

  return (
    `По запросу «${result.query}»:\n\n` +
    lines.join("\n\n") +
    `\n\nИсточники: ${result.sources.join(", ")}`
  );
}

export function formatFoundForUser(result: WebSearchResult): string {
  const lines = result.hits.map((h, i) => {
    const url = h.url ? `\n${h.url}` : "";
    const snippet =
      h.snippet.length > 280 ? h.snippet.slice(0, 277) + "..." : h.snippet;
    return `${i + 1}. ${h.title} (${h.source})\n${snippet}${url}`;
  });

  return (
    `🔍 Нашёл в интернете: «${result.query}»\n` +
    `Источники: ${result.sources.join(", ")}\n\n` +
    lines.join("\n\n")
  );
}