import type { Context } from "grammy";
import { getBotUsername } from "../bot-info.js";
import { config } from "../config.js";
import type { ResolvedReplyTarget } from "../services/reply-routing.js";
import { NO_LINK_PREVIEW } from "./reply-format.js";

const responseChatIds = new WeakMap<Context, number>();

export function isGroupChat(ctx: Context): boolean {
  return ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";
}

export function shouldRedirectToDm(ctx: Context): boolean {
  return config.groupDmOnly && isGroupChat(ctx) && Boolean(ctx.from?.id);
}

export function getResponseChatId(ctx: Context): number {
  return responseChatIds.get(ctx) ?? ctx.chat?.id ?? ctx.from!.id;
}

export function setResponseChatId(ctx: Context, chatId: number): void {
  responseChatIds.set(ctx, chatId);
}

export function clearResponseChatId(ctx: Context): void {
  responseChatIds.delete(ctx);
}

export function prepareDmContext(ctx: Context): Context {
  if (!ctx.from?.id) return ctx;

  const userId = ctx.from.id;
  setResponseChatId(ctx, userId);

  const originalReply = ctx.reply.bind(ctx);
  ctx.reply = (async (text: string, extra?: Parameters<typeof originalReply>[1]) => {
    try {
      return await ctx.api.sendMessage(userId, text, { ...extra, ...NO_LINK_PREVIEW });
    } catch (error) {
      clearResponseChatId(ctx);
      throw error;
    }
  }) as typeof ctx.reply;

  return ctx;
}

export function prepareGroupContext(ctx: Context, groupChatId?: number): Context {
  const chatId = groupChatId ?? ctx.chat?.id;
  if (!chatId) return ctx;

  setResponseChatId(ctx, chatId);

  const originalReply = ctx.reply.bind(ctx);
  ctx.reply = (async (text: string, extra?: Parameters<typeof originalReply>[1]) => {
    return ctx.api.sendMessage(chatId, text, { ...extra, ...NO_LINK_PREVIEW });
  }) as typeof ctx.reply;

  return ctx;
}

export function applyReplyTarget(
  ctx: Context,
  target: ResolvedReplyTarget,
  groupChatId?: number | null
): Context {
  if (target === "private" || target === "dm_default") {
    return prepareDmContext(ctx);
  }
  if (target === "group") {
    const gid = groupChatId ?? ctx.chat?.id;
    if (gid) return prepareGroupContext(ctx, gid);
  }
  return ctx;
}

export function isDmBlocked(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "error_code" in error &&
    (error as { error_code: number }).error_code === 403
  );
}

export function privateChatInvite(): string {
  const bot = getBotUsername();
  return bot
    ? `💬 Напиши мне в личку: @${bot}\nТам — задачи, вопросы, напоминания, ответы.\n\nНажми /start`
    : "💬 Напиши мне в личку и нажми /start — там задачи, вопросы и напоминания.";
}

export async function replyInTargetChat(ctx: Context, text: string): Promise<void> {
  const chatId = getResponseChatId(ctx);
  if (chatId === ctx.chat?.id) {
    await ctx.reply(text, NO_LINK_PREVIEW);
    return;
  }
  await ctx.api.sendMessage(chatId, text, NO_LINK_PREVIEW);
}

/** Надёжная отправка в личку пользователю (даже если запрос пришёл из группы) */
export async function sendToUserDm(
  ctx: Context,
  text: string
): Promise<{ message_id: number }> {
  const userId = ctx.from!.id;
  setResponseChatId(ctx, userId);
  return ctx.api.sendMessage(userId, text, NO_LINK_PREVIEW);
}