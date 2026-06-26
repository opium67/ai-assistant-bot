import * as learning from "./learning.js";
import type { WebSearchResult } from "./web-search.js";
import { normalizeQuery } from "./search-cache.js";
import { stripUrlsFromText } from "../utils/reply-format.js";

function cleanForStorage(text: string, max = 400): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

function looksLikeMetaAnswer(answer: string): boolean {
  const t = answer.toLowerCase().trim();
  if (t.length < 50) {
    return /^(?:читаю|ищу|запомнил|разбираюсь|обрабатываю|сейчас)/i.test(t);
  }
  return (
    /читаю\s+(?:полный\s+)?контекст/i.test(t) ||
    (/запомнил\s+ответ/i.test(t) && !/→|•|^\d+\./m.test(answer)) ||
    (/данные\s+поиска/i.test(t) && t.length < 150)
  );
}

export function buildFactFromWebAnswer(
  question: string,
  answer: string,
  search?: WebSearchResult | null
): string | null {
  const q = cleanForStorage(question, 180);
  const a = cleanForStorage(stripUrlsFromText(answer), 350);
  if (!q || a.length < 25 || looksLikeMetaAnswer(a)) return null;

  const sources = search?.sources?.length ? search.sources.join(", ") : "интернет";
  const date = new Date().toISOString().slice(0, 10);
  return `${q} → ${a} [${sources}, ${date}]`;
}

export function saveWebLearnedFact(
  userId: number,
  question: string,
  answer: string,
  options: {
    chatId?: number | null;
    search?: WebSearchResult | null;
    scope?: learning.KnowledgeScope;
  } = {}
): learning.KnowledgeItem | null {
  const fact = buildFactFromWebAnswer(question, answer, options.search);
  if (!fact) return null;

  const scope = options.scope ?? "user";
  const webQuery = normalizeQuery(
    question.replace(/^(?:уточни|найди|поищи)\s+(?:в\s+)?(?:интернет[е]?|сети|онлайн)[:\s,]*/i, "")
  );

  return learning.upsertWebKnowledge(userId, fact, {
    webQuery,
    scope,
    chatId: options.chatId,
  });
}

export function appendLearnedNote(reply: string, learned: boolean): string {
  if (!learned || looksLikeMetaAnswer(reply)) return reply;
  if (reply.length < 80) return reply;
  return `${reply}\n\n📚 Запомнил — в следующий раз отвечу быстрее.`;
}