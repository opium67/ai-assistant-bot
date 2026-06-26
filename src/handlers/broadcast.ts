import type { Bot, Context } from "grammy";
import { BUILTIN_OWNER_ID } from "../data/builtin-knowledge.js";
import { getPrimaryGroupChatId } from "../services/group-chat.js";
import {
  confirmPostedToGroup,
  sendToGroupChat,
} from "../services/post-to-group.js";

export function registerBroadcastHandlers(bot: Bot<Context>): void {
  bot.command("broadcast", async (ctx) => {
    if (!ctx.from || ctx.from.id !== BUILTIN_OWNER_ID) {
      await ctx.reply("⛔ Команда только для владельца.");
      return;
    }

    const message = ctx.match?.trim();
    if (!message) {
      await ctx.reply("Формат: /broadcast текст сообщения для группы");
      return;
    }

    const groupId = getPrimaryGroupChatId();
    if (!groupId) {
      await ctx.reply(
        "❌ Группа не привязана. Напиши боту в группе или задай TELEGRAM_GROUP_CHAT_ID."
      );
      return;
    }

    try {
      await sendToGroupChat(ctx.api, groupId, message);
      await confirmPostedToGroup(ctx, message, groupId);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Ошибка отправки";
      await ctx.reply(`❌ Не удалось отправить в группу: ${msg}`);
    }
  });
}