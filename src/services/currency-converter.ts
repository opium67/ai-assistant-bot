import {
  fetchNbrbRates,
  formatCurrencyReply,
  type CurrencyRate,
} from "./currency.js";

export type CurrencyCode = "BYN" | "PLN" | "USD" | "EUR" | "RUB";

export interface CurrencyConversion {
  amount: number;
  from: CurrencyCode;
  to: CurrencyCode;
}

const CURRENCY_TOKEN = String.raw`[a-zA-Zа-яА-ЯёЁłŁzł$€]+`;
const CURRENCY_CONNECTOR = String.raw`(?:в|to|na|w|we|→|->|=\s*\?)`;

const ALIASES: Record<CurrencyCode, RegExp[]> = {
  BYN: [/byn/i, /br\b/i, /belarus/i, /белорус/i, /бел\.?\s*руб/i, /белруб/i],
  PLN: [
    /pln/i,
    /zł/i,
    /zlot/i,
    /zl\b/i,
    /злот/i,
    /złot/i,
    /polski/i,
    /польск/i,
  ],
  USD: [/usd/i, /\$/i, /dollar/i, /dolar/i, /доллар/i, /долар/i, /бакс/i],
  EUR: [/eur/i, /€/i, /euro/i, /евро/i],
  RUB: [/rub/i, /российск/i, /рубл/i, /ruble/i, /rubel/i],
};

const WORD_TO_CODE: Record<string, CurrencyCode> = {
  byn: "BYN",
  br: "BYN",
  pln: "PLN",
  zl: "PLN",
  zł: "PLN",
  zloty: "PLN",
  zlotych: "PLN",
  złoty: "PLN",
  złotych: "PLN",
  złotego: "PLN",
  usd: "USD",
  dollar: "USD",
  dollars: "USD",
  dolar: "USD",
  dolary: "USD",
  dolara: "USD",
  dolarów: "USD",
  eur: "EUR",
  euro: "EUR",
  euros: "EUR",
  eura: "EUR",
  rub: "RUB",
  ruble: "RUB",
  rubles: "RUB",
  rubel: "RUB",
  rubli: "RUB",
  rubla: "RUB",
  злотый: "PLN",
  злотых: "PLN",
  злот: "PLN",
  злотые: "PLN",
  злотого: "PLN",
  доллар: "USD",
  доллара: "USD",
  долларов: "USD",
  евро: "EUR",
  рубль: "RUB",
  рубля: "RUB",
  рублей: "RUB",
  белруб: "BYN",
  белорусский: "BYN",
};

export function resolveCurrencyToken(token: string): CurrencyCode | null {
  const t = token.trim().toLowerCase().replace(/[.,!?]/g, "");
  if (!t) return null;

  if (WORD_TO_CODE[t]) return WORD_TO_CODE[t];

  for (const [code, patterns] of Object.entries(ALIASES) as [CurrencyCode, RegExp[]][]) {
    if (patterns.some((p) => p.test(t))) return code;
  }

  return null;
}

function parseAmount(raw: string): number | null {
  const n = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function looksLikeCurrencyConversion(text: string): boolean {
  return tryParseCurrencyConversion(text) !== null;
}

export function tryParseCurrencyConversion(text: string): CurrencyConversion | null {
  const t = text.trim();

  const patterns: Array<{ regex: RegExp; amount: number; from: number; to: number }> = [
    {
      regex: new RegExp(
        `(\\d+(?:[.,]\\d+)?)\\s*(${CURRENCY_TOKEN})\\s*${CURRENCY_CONNECTOR}\\s*(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
      to: 3,
    },
    {
      regex: new RegExp(
        `(?:сколько|ile(?:\\s+jest)?|how\\s+much\\s+is)\\s+(\\d+(?:[.,]\\d+)?)\\s+(${CURRENCY_TOKEN})\\s+${CURRENCY_CONNECTOR}\\s*(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
      to: 3,
    },
    {
      regex: new RegExp(
        `(?:convert|przelicz|переведи|конвертируй|обменяй)\\s+(\\d+(?:[.,]\\d+)?)\\s+(${CURRENCY_TOKEN})\\s+${CURRENCY_CONNECTOR}\\s*(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
      to: 3,
    },
    {
      regex: new RegExp(
        `(?:калькулятор\\s+валют|currency\\s+calc|kalkulator\\s+walut)\\s+(\\d+(?:[.,]\\d+)?)\\s+(${CURRENCY_TOKEN})\\s+${CURRENCY_CONNECTOR}\\s*(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
      to: 3,
    },
  ];

  for (const { regex, amount: ai, from: fi, to: ti } of patterns) {
    const match = t.match(regex);
    if (!match?.[ai] || !match[fi] || !match[ti]) continue;

    const amount = parseAmount(match[ai]);
    const from = resolveCurrencyToken(match[fi]);
    const to = resolveCurrencyToken(match[ti]);

    if (amount && from && to && from !== to) {
      return { amount, from, to };
    }
  }

  const implicitPatterns: Array<{ regex: RegExp; amount: number; from: number }> = [
    {
      regex: new RegExp(
        `(?:сколько\\s+(?:будет|стоит|это|сейчас)?|how\\s+much\\s+(?:is|are)|ile\\s+(?:jest|to|będzie)?)\\s*(\\d+(?:[.,]\\d+)?)\\s+(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
    },
    {
      regex: new RegExp(
        `(?:convert|przelicz|переведи|конвертируй|обменяй)\\s+(\\d+(?:[.,]\\d+)?)\\s+(${CURRENCY_TOKEN})\\s*$`,
        "i"
      ),
      amount: 1,
      from: 2,
    },
  ];

  for (const { regex, amount: ai, from: fi } of implicitPatterns) {
    const match = t.match(regex);
    if (!match?.[ai] || !match[fi]) continue;

    const amount = parseAmount(match[ai]);
    const from = resolveCurrencyToken(match[fi]);
    if (amount && from && from !== "BYN") {
      return { amount, from, to: "BYN" };
    }
  }

  return null;
}

function bynPerUnit(rate: CurrencyRate): number {
  return rate.rate / (rate.scale || 1);
}

function formatMoney(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(4).replace(/\.?0+$/, "");
}

export async function convertCurrency(
  conversion: CurrencyConversion
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const { amount, from, to } = conversion;

  if (from === to) {
    return { ok: true, text: `${formatMoney(amount)} ${from} = ${formatMoney(amount)} ${to}` };
  }

  const codes = [...new Set<CurrencyCode>([from, to].filter((c) => c !== "BYN"))];
  const rates = await fetchNbrbRates(codes);

  const rateMap = new Map<CurrencyCode, CurrencyRate>();
  for (const r of rates) {
    rateMap.set(r.code as CurrencyCode, r);
  }

  let amountByn: number;
  if (from === "BYN") {
    amountByn = amount;
  } else {
    const fromRate = rateMap.get(from);
    if (!fromRate) {
      return { ok: false, error: `Не удалось получить курс ${from} с НБРБ.` };
    }
    amountByn = amount * bynPerUnit(fromRate);
  }

  let result: number;
  if (to === "BYN") {
    result = amountByn;
  } else {
    const toRate = rateMap.get(to);
    if (!toRate) {
      return { ok: false, error: `Не удалось получить курс ${to} с НБРБ.` };
    }
    result = amountByn / bynPerUnit(toRate);
  }

  const date = rates[0]?.date ?? new Date().toISOString().slice(0, 10);
  const fromRateInfo = from !== "BYN" ? rateMap.get(from) : null;
  const toRateInfo = to !== "BYN" ? rateMap.get(to) : null;

  const lines = [
    "💱 Калькулятор валют (курс НБРБ):",
    "",
    `${formatMoney(amount)} ${from} = ${formatMoney(result)} ${to}`,
    "",
    `📅 Курс на ${date}`,
  ];

  if (fromRateInfo) {
    const unit = fromRateInfo.scale === 1 ? from : `${fromRateInfo.scale} ${from}`;
    lines.push(`• ${unit} = ${fromRateInfo.rate} BYN`);
  }
  if (toRateInfo) {
    const unit = toRateInfo.scale === 1 ? to : `${toRateInfo.scale} ${to}`;
    lines.push(`• ${unit} = ${toRateInfo.rate} BYN`);
  }

  if (from !== "BYN" && to !== "BYN" && fromRateInfo && toRateInfo) {
    const cross = bynPerUnit(fromRateInfo) / bynPerUnit(toRateInfo);
    lines.push("", `↔️ 1 ${from} ≈ ${formatMoney(cross)} ${to}`);
  }

  lines.push("", "Источник: НБРБ (Беларусь). Для IKEA PL — ориентир, не касса магазина.");
  return { ok: true, text: lines.join("\n") };
}

export async function handleCurrencyConversionText(
  text: string
): Promise<{ ok: true; text: string } | { ok: false; error: string } | null> {
  const conversion = tryParseCurrencyConversion(text);
  if (!conversion) return null;
  return convertCurrency(conversion);
}

export async function handleCurrencyRatesOrConversion(
  text: string
): Promise<string | null> {
  const converted = await handleCurrencyConversionText(text);
  if (converted) {
    return converted.ok ? converted.text : converted.error;
  }

  const { looksLikeCurrencyQuery, parseCurrencyCodes } = await import("./currency.js");

  if (!looksLikeCurrencyQuery(text)) return null;

  const rates = await fetchNbrbRates(parseCurrencyCodes(text));
  return formatCurrencyReply(rates);
}