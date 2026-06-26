import { looksLikeCurrencyQuery } from "../services/currency.js";
import { looksLikeIkeaPlQuery } from "../services/ikea-pl-search.js";
import {
  looksLikeExplicitWebSearch,
  looksLikeTimeSensitive,
} from "../services/web-search.js";
import { looksLikeWeatherQuery } from "../services/weather.js";

export type ThinkingKind =
  | "default"
  | "web"
  | "weather"
  | "currency"
  | "ikea"
  | "translate"
  | "calc"
  | "digest"
  | "group"
  | "grok"
  | "voice"
  | "photo"
  | "cache"
  | "prefetch"
  | "fast";

const LABELS: Record<ThinkingKind, string> = {
  default: "⏳ Думаю...",
  web: "🔍 Ищу в интернете...",
  weather: "🌤 Проверяю погоду (wttr.in)...",
  currency: "💱 Загружаю курс НБРБ...",
  ikea: "🔍 Анализирую IKEA Poland...",
  translate: "🌐 Перевожу...",
  calc: "⏳ Считаю...",
  digest: "📊 Собираю дайджест...",
  group: "✍️ Готовлю сообщение для группы...",
  grok: "🤖 Grok думает...",
  voice: "🎙 Распознаю голос...",
  photo: "📷 Анализирую фото...",
  cache: "⚡ Беру из кэша...",
  prefetch: "🔎 Быстрый поиск...",
  fast: "⚡ Быстрый ответ (free AI)...",
};

export function detectThinkingKind(
  prompt: string,
  options: { postToGroupMode?: boolean } = {}
): ThinkingKind {
  if (options.postToGroupMode) return "group";
  if (looksLikeExplicitWebSearch(prompt)) return "web";
  if (looksLikeWeatherQuery(prompt)) return "weather";
  if (looksLikeCurrencyQuery(prompt)) return "currency";
  if (looksLikeIkeaPlQuery(prompt)) return "ikea";
  if (/перевед|translate|na polski|на английский|на польский/i.test(prompt)) {
    return "translate";
  }
  if (looksLikeTimeSensitive(prompt)) return "web";
  return "default";
}

export function pickThinkingLabel(
  prompt: string,
  options: { postToGroupMode?: boolean; kind?: ThinkingKind } = {}
): string {
  const kind = options.kind ?? detectThinkingKind(prompt, options);
  return LABELS[kind];
}