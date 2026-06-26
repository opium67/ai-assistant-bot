import { Keyboard } from "grammy";
import type { CurrencyCode } from "./currency-converter.js";
import {
  convertCurrency,
  type CurrencyConversion,
} from "./currency-converter.js";
import { fetchNbrbRates, formatCurrencyReply } from "./currency.js";

export const CALC_AUX = {
  RATES: "📊 Курсы НБРБ",
  PAIRS: "💱 Сменить пару",
  MATH: "🔢 Математика",
} as const;

const DISPLAY: Record<CurrencyCode, string> = {
  PLN: "PL",
  BYN: "BEL",
  USD: "USD",
  EUR: "EUR",
  RUB: "RUB",
};

const TOKEN_TO_CODE: Record<string, CurrencyCode> = {
  pl: "PLN",
  pln: "PLN",
  bel: "BYN",
  byn: "BYN",
  usd: "USD",
  eur: "EUR",
  rub: "RUB",
};

/** Популярные пары — в приоритете сверху */
const PAIR_DEFINITIONS: Array<{ from: CurrencyCode; to: CurrencyCode }> = [
  { from: "PLN", to: "BYN" },
  { from: "BYN", to: "PLN" },
  { from: "USD", to: "BYN" },
  { from: "BYN", to: "USD" },
  { from: "EUR", to: "BYN" },
  { from: "BYN", to: "EUR" },
  { from: "RUB", to: "BYN" },
  { from: "BYN", to: "RUB" },
  { from: "PLN", to: "USD" },
  { from: "USD", to: "PLN" },
  { from: "PLN", to: "EUR" },
  { from: "EUR", to: "PLN" },
  { from: "PLN", to: "RUB" },
  { from: "RUB", to: "PLN" },
  { from: "EUR", to: "USD" },
  { from: "USD", to: "EUR" },
  { from: "EUR", to: "RUB" },
  { from: "RUB", to: "EUR" },
];

const QUICK_AMOUNTS = ["50", "100", "500", "1000", "5000"] as const;

const PAIR_LABELS = new Map<string, { from: CurrencyCode; to: CurrencyCode }>();

for (const pair of PAIR_DEFINITIONS) {
  PAIR_LABELS.set(formatPairButton(pair.from, pair.to), pair);
}

export function formatPairButton(from: CurrencyCode, to: CurrencyCode): string {
  return `${DISPLAY[from]}→${DISPLAY[to]}`;
}

export function parsePairButton(
  text: string
): { from: CurrencyCode; to: CurrencyCode } | null {
  const trimmed = text.trim();
  const cached = PAIR_LABELS.get(trimmed);
  if (cached) return cached;

  const match = trimmed.match(/^([a-z]{2,3})\s*[-→]\s*([a-z]{2,3})$/i);
  if (!match) return null;

  const from = TOKEN_TO_CODE[match[1].toLowerCase()];
  const to = TOKEN_TO_CODE[match[2].toLowerCase()];
  if (!from || !to || from === to) return null;

  return { from, to };
}

export function isCurrencyPairButton(text: string): boolean {
  return parsePairButton(text) !== null;
}

export function isCalcAuxButton(text: string): boolean {
  const t = text.trim();
  return (
    t === CALC_AUX.RATES ||
    t === CALC_AUX.PAIRS ||
    t === CALC_AUX.MATH ||
    QUICK_AMOUNTS.includes(t as (typeof QUICK_AMOUNTS)[number])
  );
}

export function encodePairSession(from: CurrencyCode, to: CurrencyCode): string {
  return `pair:${from}:${to}`;
}

export function decodePairSession(
  extra: string | null | undefined
): { from: CurrencyCode; to: CurrencyCode } | null {
  if (!extra?.startsWith("pair:")) return null;
  const [, from, to] = extra.split(":");
  if (!from || !to) return null;
  if (!["PLN", "BYN", "USD", "EUR", "RUB"].includes(from)) return null;
  if (!["PLN", "BYN", "USD", "EUR", "RUB"].includes(to)) return null;
  return { from: from as CurrencyCode, to: to as CurrencyCode };
}

export function buildCurrencyPairsKeyboard(backLabel: string): Keyboard {
  const kb = new Keyboard();

  for (let i = 0; i < PAIR_DEFINITIONS.length; i += 2) {
    const left = PAIR_DEFINITIONS[i];
    const right = PAIR_DEFINITIONS[i + 1];
    kb.text(formatPairButton(left.from, left.to));
    if (right) {
      kb.text(formatPairButton(right.from, right.to));
    }
    kb.row();
  }

  return kb
    .text(CALC_AUX.RATES)
    .text(CALC_AUX.MATH)
    .row()
    .text(backLabel)
    .resized()
    .persistent();
}

export function buildCurrencyAmountKeyboard(
  pair: { from: CurrencyCode; to: CurrencyCode },
  backLabel: string
): Keyboard {
  const kb = new Keyboard();
  kb.text("50").text("100").text("500").row();
  kb.text("1000").text("5000").row();
  kb.text(CALC_AUX.PAIRS).text(CALC_AUX.RATES).row();
  kb.text(backLabel).resized().persistent();
  return kb;
}

export function buildCalcMathKeyboard(backLabel: string): Keyboard {
  return new Keyboard()
    .text(CALC_AUX.PAIRS)
    .text(CALC_AUX.RATES)
    .row()
    .text(backLabel)
    .resized()
    .persistent();
}

export function calcIntroText(): string {
  return (
    "💱 Калькулятор валют\n\n" +
    "1️⃣ Выбери пару кнопкой (PL→BEL, EUR→RUB…)\n" +
    "2️⃣ Введи сумму числом или нажми 100 / 500\n\n" +
    "Курс — НБРБ (Беларусь)."
  );
}

export function pairPromptText(from: CurrencyCode, to: CurrencyCode): string {
  return (
    `💱 ${DISPLAY[from]} → ${DISPLAY[to]}\n\n` +
    `Введи сумму в ${DISPLAY[from]} или выбери быструю кнопку ниже.`
  );
}

export function mathModeText(): string {
  return (
    "🔢 Математика\n\n" +
    "Примеры:\n" +
    "• 1500 * 1.2 + 200\n" +
    "• посчитай 1200 + 15%\n\n" +
    "💱 Сменить пару — вернуться к валютам."
  );
}

function parseAmountInput(text: string): number | null {
  const n = Number(text.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function runPairConversion(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode
): Promise<string> {
  const result = await convertCurrency({ amount, from, to } satisfies CurrencyConversion);
  return result.ok ? result.text : result.error;
}

export async function fetchAllRatesReply(): Promise<string> {
  const rates = await fetchNbrbRates(["USD", "EUR", "PLN", "RUB"]);
  return formatCurrencyReply(rates);
}

export function tryParseQuickAmount(text: string): number | null {
  return parseAmountInput(text);
}