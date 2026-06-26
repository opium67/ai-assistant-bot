import type { SearchHit } from "./web-search.js";

const USER_AGENT = "GrandisGroupBot/1.0 (Telegram assistant)";

export interface CurrencyRate {
  code: string;
  name: string;
  scale: number;
  rate: number;
  date: string;
}

export function looksLikeCurrencyQuery(text: string): boolean {
  const t = text.toLowerCase();
  if (
    /курс|доллар|евро|usd|eur|рубл|валют|злот|pln|byn|zł|zlot|dolar|euro|convert|przelicz|kurs|walut/i.test(
      t
    )
  ) {
    return true;
  }
  if (/сколько\s+(?:стоит|сейчас)\s+(?:доллар|евро|злот)/i.test(t)) return true;
  if (/ile\s+(?:jest|kosztuje)\s+/i.test(t)) return true;
  if (/how\s+much\s+is\s+\d+/i.test(t)) return true;
  if (/калькулятор\s+валют|currency\s+calc|kalkulator\s+walut/i.test(t)) return true;
  return false;
}

export function parseCurrencyCodes(text: string): string[] {
  const t = text.toLowerCase();
  const codes: string[] = [];

  if (/usd|доллар|\$/i.test(t)) codes.push("USD");
  if (/eur|евро|€/i.test(t)) codes.push("EUR");
  if (/rub|российск|рубл/i.test(t)) codes.push("RUB");
  if (/pln|злот|zł|zlot/i.test(t)) codes.push("PLN");
  if (/byn|белорус|бел\.?\s*руб/i.test(t)) codes.push("BYN");

  if (codes.length === 0) {
    if (/курс|валют/i.test(t)) {
      codes.push("USD", "EUR", "PLN");
    } else {
      codes.push("USD");
    }
  }

  return [...new Set(codes)];
}

const CACHE_TTL_MS = 5 * 60 * 1000;

type NbrbRateRow = {
  Cur_OfficialName?: string;
  Cur_Abbreviation?: string;
  Cur_Scale?: number;
  Cur_OfficialRate?: number;
  Date?: string;
};

let ratesCache: { rates: Map<string, CurrencyRate>; fetchedAt: number } | null = null;

function mapNbrbRow(data: NbrbRateRow, fallbackCode?: string): CurrencyRate | null {
  if (!data.Cur_OfficialRate) return null;

  const code = (data.Cur_Abbreviation ?? fallbackCode ?? "").toUpperCase();
  if (!code) return null;

  return {
    code,
    name: data.Cur_OfficialName ?? code,
    scale: data.Cur_Scale ?? 1,
    rate: data.Cur_OfficialRate,
    date: data.Date?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  };
}

async function fetchNbrbBatch(): Promise<Map<string, CurrencyRate>> {
  const map = new Map<string, CurrencyRate>();

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("https://www.nbrb.by/api/exrates/rates?periodicity=0", {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
        continue;
      }

      const rows = (await res.json()) as NbrbRateRow[];
      for (const row of rows) {
        const rate = mapNbrbRow(row);
        if (rate) map.set(rate.code, rate);
      }
      if (map.size > 0) return map;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }
  }

  return map;
}

export async function getCachedOrFetchRates(): Promise<Map<string, CurrencyRate>> {
  if (ratesCache && Date.now() - ratesCache.fetchedAt < CACHE_TTL_MS) {
    return ratesCache.rates;
  }

  const rates = await fetchNbrbBatch();
  ratesCache = { rates, fetchedAt: Date.now() };
  return rates;
}

async function fetchNbrbRate(code: string): Promise<CurrencyRate | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(
        `https://www.nbrb.by/api/exrates/rates/${code}?parammode=2`,
        {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (!res.ok) {
        if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
        continue;
      }

      const data = (await res.json()) as NbrbRateRow;
      const rate = mapNbrbRow(data, code);
      if (rate) return rate;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }
  }

  const cached = await getCachedOrFetchRates();
  return cached.get(code.toUpperCase()) ?? null;
}

export async function fetchNbrbRates(codes: string[]): Promise<CurrencyRate[]> {
  const unique = [...new Set(codes.map((c) => c.toUpperCase()).filter((c) => c !== "BYN"))];
  if (unique.length === 0) return [];

  const cache = await getCachedOrFetchRates();
  const rates: CurrencyRate[] = [];
  const missing: string[] = [];

  for (const code of unique) {
    const cachedRate = cache.get(code);
    if (cachedRate) {
      rates.push(cachedRate);
    } else {
      missing.push(code);
    }
  }

  for (const code of missing) {
    const rate = await fetchNbrbRate(code);
    if (rate) {
      rates.push(rate);
      cache.set(rate.code, rate);
    }
  }

  return rates;
}

export function formatCurrencyReply(rates: CurrencyRate[]): string {
  if (rates.length === 0) {
    return "Не удалось получить курс НБРБ. Попробуй позже.";
  }

  const lines = ["💱 Официальный курс НБРБ (Беларусь):", ""];

  for (const r of rates) {
    const unit = r.scale === 1 ? r.code : `${r.scale} ${r.code}`;
    lines.push(`• ${r.name}: ${r.rate} BYN за ${unit}`);
  }

  lines.push("", `📅 На ${rates[0].date}`);
  return lines.join("\n");
}

export function currencyToSearchHit(rate: CurrencyRate): SearchHit {
  const unit = rate.scale === 1 ? rate.code : `${rate.scale} ${rate.code}`;
  return {
    title: `НБРБ: ${rate.name}`,
    snippet: `Официальный курс ${rate.code}: ${rate.rate} BYN за ${unit} (на ${rate.date}).`,
    source: "НБРБ",
  };
}