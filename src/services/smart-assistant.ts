import type { Context } from "grammy";
import * as grok from "./grok.js";
import * as memory from "./memory.js";
import * as autoLearn from "./auto-learn.js";
import * as learning from "./learning.js";
import {
  buildModeHintContext,
  detectModeHint,
} from "./intents.js";
import {
  formatFoundForUser,
  formatWebContext,
  formatFallbackAnswer,
  looksLikeExplicitWebSearch,
  looksLikeSkipWebSearch,
  looksLikeTimeSensitive,
  parseWebSearchRequest,
  responseNeedsWebSearch,
  searchWeb,
  shouldProactiveWebSearch,
  type WebSearchResult,
} from "./web-search.js";
import { looksLikeCurrencyQuery } from "./currency.js";
import { handleCurrencyRatesOrConversion } from "./currency-converter.js";
import { getCachedSearch, saveSearchCache } from "./search-cache.js";
import { NO_LINK_PREVIEW, sanitizeAssistantReply } from "../utils/reply-format.js";
import { getResponseChatId } from "../utils/chat-target.js";
import {
  fetchWeather,
  formatWeatherReply,
  looksLikeWeatherQuery,
  parseWeatherLocation,
} from "./weather.js";
import {
  buildIkeaAnalysisContext,
  fetchIkeaPlSearch,
  formatIkeaLinkedReply,
  ikeaSearchToWebResult,
  looksLikeIkeaPlQuery,
  looksLikeMetaIkeaReply,
} from "./ikea-pl-search.js";
import { pickThinkingLabel } from "../utils/thinking.js";
import { prefetchIkeaContext } from "./ikea-prefetch.js";
import { tryFastChatReply } from "./fast-chat.js";
import { overflowAiReply } from "./ai-providers.js";
import { isRateLimitError } from "./model-pool.js";
import { config } from "../config.js";

const TELEGRAM_MAX = 4000;
const GROK_RETRIES = 3;

function looksUncertainReply(reply: string): boolean {
  return /не\s+(?:понял|знаю|уверен)|уточни(?:те)?|переформулируй|не\s+могу\s+ответить|не\s+распознал/i.test(
    reply
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function safeGrokChat(
  userId: number,
  prompt: string,
  history: ReturnType<typeof memory.getChatHistory>,
  memoryContext: string,
  options: grok.ChatOptions = {}
): Promise<string> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < GROK_RETRIES; attempt++) {
    try {
      return sanitizeAssistantReply(
        await grok.chat(userId, prompt, history, memoryContext, options)
      );
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < GROK_RETRIES - 1) {
        await sleep(1500 * (attempt + 1));
      }
    }
  }

  const errMsg = lastError?.message ?? "";
  if (isRateLimitError(errMsg) && config.grokOverflowProviders.length > 0) {
    const overflow = await overflowAiReply(prompt, memoryContext);
    if (overflow) {
      return sanitizeAssistantReply(
        `${overflow.value}\n\n<i>↪️ запас: ${overflow.provider}/${overflow.model}</i>`
      );
    }
  }

  throw lastError ?? new Error("Grok недоступен");
}

async function resolveSearch(query: string): Promise<WebSearchResult | null> {
  const cached = getCachedSearch(query);
  if (cached) {
    console.log(`search cache hit: "${query}"`);
    return cached;
  }

  const result = await searchWeb(query);
  if (result) saveSearchCache(query, result);
  return result;
}

async function replyLong(ctx: Context, text: string): Promise<void> {
  const clean = sanitizeAssistantReply(text);
  if (clean.length <= TELEGRAM_MAX) {
    await ctx.reply(clean, NO_LINK_PREVIEW);
    return;
  }

  let offset = 0;
  while (offset < clean.length) {
    await ctx.reply(clean.slice(offset, offset + TELEGRAM_MAX), NO_LINK_PREVIEW);
    offset += TELEGRAM_MAX;
  }
}

async function updateThinking(
  ctx: Context,
  messageId: number,
  text: string
): Promise<void> {
  const chatId = getResponseChatId(ctx);
  if (!chatId) return;
  try {
    await ctx.api.editMessageText(chatId, messageId, text);
  } catch {
    /* ignore */
  }
}

async function removeThinking(ctx: Context, messageId: number): Promise<void> {
  const chatId = getResponseChatId(ctx);
  if (!chatId) return;
  try {
    await ctx.api.deleteMessage(chatId, messageId);
  } catch {
    /* ignore */
  }
}

export async function sendLongMessage(
  ctx: Context,
  messageId: number,
  text: string
): Promise<void> {
  const chatId = getResponseChatId(ctx);
  if (!chatId) return;

  const clean = sanitizeAssistantReply(text);
  const chunk = clean.slice(0, TELEGRAM_MAX);
  try {
    await ctx.api.editMessageText(chatId, messageId, chunk, NO_LINK_PREVIEW);
  } catch {
    await ctx.reply(chunk, NO_LINK_PREVIEW);
  }

  if (clean.length <= TELEGRAM_MAX) return;

  let offset = TELEGRAM_MAX;
  while (offset < clean.length) {
    await ctx.reply(clean.slice(offset, offset + TELEGRAM_MAX), NO_LINK_PREVIEW);
    offset += TELEGRAM_MAX;
  }
}

export interface SmartChatOptions {
  thinkingId: number;
  forceWeb?: boolean;
  knowledgeScope: learning.KnowledgeScope;
  memoryContextOverride?: string;
  /** Не показывать черновик ответа в чате (например, публикация в группу) */
  suppressReplyDisplay?: boolean;
}

async function deliverAssistantReply(
  ctx: Context,
  messageId: number,
  text: string,
  suppress?: boolean
): Promise<void> {
  if (suppress) {
    await removeThinking(ctx, messageId);
    return;
  }
  await sendLongMessage(ctx, messageId, text);
}

export interface SmartChatResult {
  reply: string;
  learned: boolean;
  searched: boolean;
}

async function runWebSearchFlow(
  ctx: Context,
  userId: number,
  prompt: string,
  thinkingId: number,
  history: ReturnType<typeof memory.getChatHistory>,
  memoryContext: string,
  knowledgeScope: learning.KnowledgeScope,
  searchQuery: string,
  showFoundPreview: boolean,
  suppressReplyDisplay = false
): Promise<SmartChatResult> {
  await updateThinking(ctx, thinkingId, "🔍 Ищу в интернете...");
  const searchResult = await resolveSearch(searchQuery);

  const webContext = searchResult ? formatWebContext(searchResult) : undefined;

  let reply: string;
  try {
    reply = await safeGrokChat(userId, prompt, history, memoryContext, {
      webContext,
      allowGrokWeb: !searchResult || searchResult.hits.length === 0,
    });

    if (responseNeedsWebSearch(reply)) {
      reply = await safeGrokChat(userId, prompt, history, memoryContext, {
        webContext,
        allowGrokWeb: true,
      });
    }
  } catch (error) {
    if (searchResult) {
      if (looksLikeIkeaPlQuery(prompt)) {
        reply = formatIkeaLinkedReply(prompt, searchResult, { grokUnavailable: true });
      } else {
        reply = formatFallbackAnswer(searchResult);
        reply += "\n\n⚠️ Grok временно недоступен — ответ составлен из найденных данных.";
      }
    } else {
      throw error;
    }
  }

  if (responseNeedsWebSearch(reply) && searchResult) {
    reply = formatFallbackAnswer(searchResult);
  }

  const learned = Boolean(
    autoLearn.saveWebLearnedFact(userId, prompt, reply, {
      chatId: ctx.chat?.id,
      search: searchResult,
      scope: knowledgeScope,
    })
  );

  const finalReply = autoLearn.appendLearnedNote(reply, learned);

  if (showFoundPreview && !suppressReplyDisplay) {
    await removeThinking(ctx, thinkingId);

    const foundMessage = searchResult
      ? formatFoundForUser(searchResult)
      : `🔍 По запросу «${searchQuery}» ничего не нашёл. Отвечаю из доступных данных:`;

    await replyLong(ctx, foundMessage);
    await replyLong(ctx, finalReply);
  } else {
    await deliverAssistantReply(ctx, thinkingId, finalReply, suppressReplyDisplay);
  }

  return { reply: finalReply, learned, searched: true };
}

async function handleCurrencyChat(
  ctx: Context,
  userId: number,
  prompt: string,
  thinkingId: number,
  knowledgeScope: learning.KnowledgeScope,
  suppressReplyDisplay = false
): Promise<SmartChatResult> {
  await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "currency" }));
  const currencyReply = await handleCurrencyRatesOrConversion(prompt);

  if (!currencyReply) {
    return runWebSearchFlow(
      ctx,
      userId,
      prompt,
      thinkingId,
      memory.getChatHistory(userId),
      learning.buildLearningContext(userId, ctx.chat?.id) +
        buildModeHintContext(detectModeHint(prompt)),
      knowledgeScope,
      prompt,
      false,
      suppressReplyDisplay
    );
  }

  const learned = Boolean(
    autoLearn.saveWebLearnedFact(userId, prompt, currencyReply, {
      chatId: ctx.chat?.id,
      scope: knowledgeScope,
    })
  );

  const finalReply = autoLearn.appendLearnedNote(currencyReply, learned);
  await deliverAssistantReply(ctx, thinkingId, finalReply, suppressReplyDisplay);
  return { reply: finalReply, learned, searched: true };
}

async function handleWeatherChat(
  ctx: Context,
  userId: number,
  prompt: string,
  thinkingId: number,
  history: ReturnType<typeof memory.getChatHistory>,
  memoryContext: string,
  knowledgeScope: learning.KnowledgeScope,
  suppressReplyDisplay = false
): Promise<SmartChatResult> {
  await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "weather" }));
  const city = parseWeatherLocation(prompt);
  const weather = await fetchWeather(city);

  if (!weather) {
    return runWebSearchFlow(
      ctx,
      userId,
      prompt,
      thinkingId,
      history,
      memoryContext,
      knowledgeScope,
      `погода ${city}`,
      false,
      suppressReplyDisplay
    );
  }

  const reply = formatWeatherReply(weather);

  const learned = Boolean(
    autoLearn.saveWebLearnedFact(userId, prompt, reply, {
      chatId: ctx.chat?.id,
      scope: knowledgeScope,
    })
  );

  const finalReply = autoLearn.appendLearnedNote(reply, learned);
  await deliverAssistantReply(ctx, thinkingId, finalReply, suppressReplyDisplay);
  return { reply: finalReply, learned, searched: true };
}

async function handleIkeaPlChat(
  ctx: Context,
  userId: number,
  prompt: string,
  thinkingId: number,
  history: ReturnType<typeof memory.getChatHistory>,
  memoryContext: string,
  knowledgeScope: learning.KnowledgeScope,
  suppressReplyDisplay = false
): Promise<SmartChatResult> {
  await updateThinking(ctx, thinkingId, "🔍 Анализирую IKEA Poland (ikea.com/pl)...");

  const search = await fetchIkeaPlSearch(prompt);
  const webResult = ikeaSearchToWebResult(search);
  const ikeaContext = buildIkeaAnalysisContext(prompt, search);
  const enrichedMemory = memoryContext + ikeaContext;

  let grokAnalysis: string | undefined;
  let grokUnavailable = false;

  try {
    grokAnalysis = await safeGrokChat(userId, prompt, history, enrichedMemory, {
      webContext: webResult ? formatWebContext(webResult) : undefined,
      allowGrokWeb: !search.site,
    });

    if (looksLikeMetaIkeaReply(grokAnalysis) || responseNeedsWebSearch(grokAnalysis)) {
      try {
        grokAnalysis = await safeGrokChat(userId, prompt, history, enrichedMemory, {
          allowGrokWeb: true,
        });
      } catch {
        grokUnavailable = true;
      }
    }
  } catch {
    grokUnavailable = true;
  }

  if (grokAnalysis && looksLikeMetaIkeaReply(grokAnalysis)) {
    grokAnalysis = undefined;
  }

  const finalReply = formatIkeaLinkedReply(prompt, search, {
    analysis: grokAnalysis,
    grokUnavailable,
  });

  const learned = Boolean(
    grokAnalysis &&
      autoLearn.saveWebLearnedFact(userId, prompt, finalReply, {
        chatId: ctx.chat?.id,
        search: webResult ?? undefined,
        scope: knowledgeScope,
      })
  );

  const output = autoLearn.appendLearnedNote(finalReply, learned);
  await deliverAssistantReply(ctx, thinkingId, output, suppressReplyDisplay);

  return { reply: output, learned, searched: true };
}

export async function handleSmartChat(
  ctx: Context,
  userId: number,
  prompt: string,
  options: SmartChatOptions
): Promise<SmartChatResult> {
  const { thinkingId, knowledgeScope, suppressReplyDisplay } = options;
  const forceWeb =
    options.forceWeb ??
    (looksLikeExplicitWebSearch(prompt) ||
      (config.smartWebEnabled && looksLikeTimeSensitive(prompt)));

  await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt));

  const history = memory.getChatHistory(userId);
  const modeHint = detectModeHint(prompt);
  const memoryContext =
    options.memoryContextOverride ??
    learning.buildLearningContext(userId, ctx.chat?.id) +
      buildModeHintContext(modeHint);

  const searchQuery = parseWebSearchRequest(prompt) ?? prompt;

  if (looksLikeIkeaPlQuery(prompt)) {
    return handleIkeaPlChat(
      ctx,
      userId,
      prompt,
      thinkingId,
      history,
      memoryContext,
      knowledgeScope,
      suppressReplyDisplay
    );
  }

  if (looksLikeWeatherQuery(prompt)) {
    return handleWeatherChat(
      ctx,
      userId,
      prompt,
      thinkingId,
      history,
      memoryContext,
      knowledgeScope,
      suppressReplyDisplay
    );
  }

  if (looksLikeCurrencyQuery(prompt)) {
    return handleCurrencyChat(
      ctx,
      userId,
      prompt,
      thinkingId,
      knowledgeScope,
      suppressReplyDisplay
    );
  }

  if (looksLikeSkipWebSearch(prompt)) {
    await updateThinking(ctx, thinkingId, "⚡ Быстрый ответ...");
    const fast = await tryFastChatReply(prompt, memoryContext);
    if (fast) {
      const tagged = `${fast.reply}\n\n<i>⚡ ${fast.provider}/${fast.model}</i>`;
      await deliverAssistantReply(ctx, thinkingId, tagged, suppressReplyDisplay);
      return { reply: fast.reply, learned: false, searched: false };
    }

    await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "grok" }));
    const reply = await safeGrokChat(userId, prompt, history, memoryContext);
    if (
      config.smartWebEnabled &&
      (responseNeedsWebSearch(reply) || looksUncertainReply(reply))
    ) {
      return runWebSearchFlow(
        ctx,
        userId,
        prompt,
        thinkingId,
        history,
        memoryContext,
        knowledgeScope,
        searchQuery,
        false,
        suppressReplyDisplay
      );
    }
    await deliverAssistantReply(ctx, thinkingId, reply, suppressReplyDisplay);
    return { reply, learned: false, searched: false };
  }

  const [cachedFact, prefetchContext] = await Promise.all([
    Promise.resolve(
      !looksLikeTimeSensitive(prompt)
        ? learning.findFreshWebFact(userId, prompt, ctx.chat?.id)
        : null
    ),
    prefetchIkeaContext(prompt).catch(() => null),
  ]);

  if (cachedFact && !looksLikeTimeSensitive(prompt)) {
    await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "cache" }));
    const reply = `📚 Из памяти (обновлено ${cachedFact.verifiedDate}):\n\n${cachedFact.answer}`;
    await deliverAssistantReply(ctx, thinkingId, reply, suppressReplyDisplay);
    return { reply, learned: false, searched: false };
  }

  const enrichedMemory =
    memoryContext + (prefetchContext ?? "");
  if (prefetchContext) {
    await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "prefetch" }));
  }

  if (shouldProactiveWebSearch(prompt) && !forceWeb) {
    return runWebSearchFlow(
      ctx,
      userId,
      prompt,
      thinkingId,
      history,
      enrichedMemory,
      knowledgeScope,
      searchQuery,
      false,
      suppressReplyDisplay
    );
  }

  await updateThinking(ctx, thinkingId, "⚡ Быстрый ответ...");
  const fast = await tryFastChatReply(prompt, enrichedMemory);
  if (fast) {
    const tagged = `${fast.reply}\n\n<i>⚡ ${fast.provider}/${fast.model}</i>`;
    await deliverAssistantReply(ctx, thinkingId, tagged, suppressReplyDisplay);
    return { reply: fast.reply, learned: false, searched: false };
  }

  await updateThinking(ctx, thinkingId, pickThinkingLabel(prompt, { kind: "grok" }));

  let reply: string;
  try {
    reply = await safeGrokChat(userId, prompt, history, enrichedMemory, {
      allowGrokWeb: config.smartWebEnabled && config.grokBackend === "subscription",
    });
  } catch {
    return runWebSearchFlow(
      ctx,
      userId,
      prompt,
      thinkingId,
      history,
      enrichedMemory,
      knowledgeScope,
      searchQuery,
      forceWeb,
      suppressReplyDisplay
    );
  }

  if (
    !responseNeedsWebSearch(reply) &&
    !forceWeb &&
    !looksUncertainReply(reply)
  ) {
    await deliverAssistantReply(ctx, thinkingId, reply, suppressReplyDisplay);
    return { reply, learned: false, searched: false };
  }

  if (
    config.smartWebEnabled &&
    config.grokBackend === "subscription" &&
    !forceWeb
  ) {
    await updateThinking(ctx, thinkingId, "🔍 Grok ищет в интернете...");
    try {
      const webReply = await safeGrokChat(userId, prompt, history, enrichedMemory, {
        allowGrokWeb: true,
      });
      if (!responseNeedsWebSearch(webReply) && !looksUncertainReply(webReply)) {
        await deliverAssistantReply(ctx, thinkingId, webReply, suppressReplyDisplay);
        return { reply: webReply, learned: false, searched: true };
      }
    } catch {
      /* fall through to DuckDuckGo */
    }
  }

  return runWebSearchFlow(
    ctx,
    userId,
    prompt,
    thinkingId,
    history,
    enrichedMemory,
    knowledgeScope,
    searchQuery,
    forceWeb,
    suppressReplyDisplay
  );
}