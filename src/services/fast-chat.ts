import {
  looksLikeExplicitWebSearch,
  looksLikeTimeSensitive,
} from "./web-search.js";
import { looksLikeCurrencyQuery } from "./currency.js";
import { looksLikeIkeaPlQuery } from "./ikea-pl-search.js";
import { looksLikeWeatherQuery } from "./weather.js";
import { fastAiReply } from "./ai-providers.js";

function looksLikeFastModelQuery(prompt: string): boolean {
  const t = prompt.trim();
  if (t.length > 180) return false;
  if (
    looksLikeTimeSensitive(t) ||
    looksLikeExplicitWebSearch(t) ||
    looksLikeWeatherQuery(t) ||
    looksLikeCurrencyQuery(t) ||
    looksLikeIkeaPlQuery(t)
  ) {
    return false;
  }

  if (/^(?:привет|здарова|спасибо|благодарю|пока|хай|hello|hi|hey)\b/i.test(t)) {
    return true;
  }

  if (/^переведи\s+.{1,100}$/i.test(t)) return true;

  if (
    t.length <= 100 &&
    !/\b(?:кто|что|где|когда|почему|зачем|сколько\s+стоит|актуальн|новост|министр|президент|курс\s+на\s+сегодня)\b/i.test(
      t
    )
  ) {
    return true;
  }

  return false;
}

function looksLikeWeakFastReply(reply: string): boolean {
  return (
    reply.length < 8 ||
    /не\s+(?:знаю|могу|уверен)|уточни|переформулируй|as an ai|language model/i.test(
      reply
    )
  );
}

export async function tryFastChatReply(
  prompt: string,
  memoryContext = ""
): Promise<{ reply: string; provider: string; model: string } | null> {
  if (!looksLikeFastModelQuery(prompt)) return null;

  const result = await fastAiReply(prompt, memoryContext);
  if (!result || looksLikeWeakFastReply(result.value)) return null;

  return {
    reply: result.value,
    provider: result.provider,
    model: result.model,
  };
}