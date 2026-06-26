import type { Context } from "grammy";
import { handleSmartChat } from "./smart-assistant.js";
import * as memory from "./memory.js";
import * as learning from "./learning.js";
import { buildModeHintContext, detectModeHint } from "./intents.js";
import { sanitizeAssistantReply } from "../utils/reply-format.js";

export const GROK_CONFUSED_HINT = `

[Режим fallback: локальные правила бота не распознали запрос.
Ты — основной интеллект Grok. Разберись с намерением пользователя.
Если нужны актуальные данные — обязательно ищи в интернете.
Дай готовый полезный ответ, не отправляй только к командам /addtask /remind.
Если это задача или напоминание — помоги сформулировать или объясни что сделать.]`;

export async function askGrokFallback(
  ctx: Context,
  userId: number,
  prompt: string,
  reason?: string
): Promise<void> {
  const thinking = await ctx.reply("🤖 Не распознал — Grok ищет ответ...");

  const scope: learning.KnowledgeScope =
    ctx.chat?.type === "group" || ctx.chat?.type === "supergroup" ? "group" : "user";

  const memoryContext =
    learning.buildLearningContext(userId, ctx.chat?.id) +
    buildModeHintContext(detectModeHint(prompt)) +
    GROK_CONFUSED_HINT +
    (reason ? `\n[Причина fallback: ${reason}]` : "");

  const result = await handleSmartChat(ctx, userId, prompt, {
    thinkingId: thinking.message_id,
    forceWeb: true,
    knowledgeScope: scope,
    memoryContextOverride: memoryContext,
  });

  memory.saveMessage(userId, "user", prompt);
  memory.saveMessage(userId, "assistant", sanitizeAssistantReply(result.reply));
}