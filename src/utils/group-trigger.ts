import type { Context } from "grammy";
import { getBotId, getBotUsername } from "../bot-info.js";
import { config } from "../config.js";

export interface GroupCheckResult {
  shouldRespond: boolean;
  cleanText: string;
  reason?: string;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isPrivateChat(ctx: Context): boolean {
  return ctx.chat?.type === "private";
}

function resolveBotUsername(ctx: Context): string {
  return ctx.me?.username ?? getBotUsername();
}

function resolveBotId(ctx: Context): number {
  return ctx.me?.id ?? getBotId();
}

function isBotMentioned(ctx: Context, text: string): boolean {
  const username = resolveBotUsername(ctx);
  const botId = resolveBotId(ctx);

  if (username) {
    const mention = `@${username.toLowerCase()}`;
    if (text.toLowerCase().includes(mention)) return true;
  }

  const entities = ctx.message?.entities ?? [];
  return entities.some((entity) => {
    if (entity.type === "mention" && username) {
      const value = text.slice(entity.offset, entity.offset + entity.length).toLowerCase();
      return value === `@${username.toLowerCase()}`;
    }
    if (entity.type === "text_mention" && botId) {
      return entity.user?.id === botId;
    }
    return false;
  });
}

function findTriggerWord(text: string): string | undefined {
  const lower = text.toLowerCase().trim();
  return config.groupTriggerWords.find((word) => {
    if (lower.startsWith(word)) return true;
    if (lower.includes(` ${word} `)) return true;
    if (lower.includes(`${word},`)) return true;
    if (lower.includes(`${word}:`)) return true;
    return false;
  });
}

function stripTriggers(text: string, botUsername?: string): string {
  let clean = text;

  if (botUsername) {
    clean = clean.replace(new RegExp(`@${escapeRegex(botUsername)}`, "gi"), "");
  }

  for (const word of config.groupTriggerWords) {
    clean = clean.replace(new RegExp(`^${escapeRegex(word)}[,\\s:—-]*`, "i"), "");
    clean = clean.replace(new RegExp(`\\s${escapeRegex(word)}[,\\s:—-]*`, "gi"), " ");
  }

  return clean.replace(/\s+/g, " ").trim();
}

export function checkGroupMessage(ctx: Context, text: string): GroupCheckResult {
  if (isPrivateChat(ctx)) {
    return { shouldRespond: true, cleanText: text, reason: "private" };
  }

  const mentioned = isBotMentioned(ctx, text);
  const replyToBot = isReplyToBot(ctx);
  const trigger = findTriggerWord(text);

  if (!mentioned && !replyToBot && !trigger) {
    return { shouldRespond: false, cleanText: text, reason: "no-trigger" };
  }

  const cleanText = stripTriggers(text, resolveBotUsername(ctx)) || text;
  return {
    shouldRespond: true,
    cleanText,
    reason: mentioned ? "mention" : replyToBot ? "reply" : "keyword",
  };
}

function isReplyToBot(ctx: Context): boolean {
  const replyFrom = ctx.message?.reply_to_message?.from;
  const botId = resolveBotId(ctx);
  return Boolean(replyFrom?.is_bot && botId && replyFrom.id === botId);
}

export function getGroupUsageHint(botUsername?: string): string {
  const mention = botUsername ? `@${botUsername}` : "@бот";
  if (config.groupDmOnly) {
    return (
      `По умолчанию — в личке ${mention}.\n` +
      `В группе: «пингани @user», «в группу: ...», «для всех: ...»\n` +
      `В личку: «в лс: ...» или просто пиши ${mention}`
    );
  }
  const words = config.groupTriggerWords.join(", ");
  return (
    `В группе:\n` +
    `• ${mention} ваш вопрос\n` +
    `• слова: ${words}\n` +
    `• reply на ответ бота`
  );
}