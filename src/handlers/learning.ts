import type { Bot, Context } from "grammy";
import * as learning from "../services/learning.js";
import { formatPersonasList, getPersona, PERSONAS } from "../services/personas.js";

function isGroupChat(ctx: Context): boolean {
  return ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";
}

export function registerLearningCommands(bot: Bot<Context>): void {
  bot.command("learn", async (ctx) => {
    const input = ctx.match?.trim();
    if (!input) {
      await ctx.reply(
        "Формат:\n" +
          "/learn Мой бизнес — продажа мебели\n" +
          "/learn rule Всегда отвечай кратко\n" +
          "/learn style Дружелюбный тон, на «ты»\n" +
          "/learn business Работаем с 9:00 до 21:00\n\n" +
          "Для группы добавь: /learn group rule Не спамить ссылками"
      );
      return;
    }

    const userId = ctx.from!.id;
    let text = input;
    let scope: learning.KnowledgeScope = "user";

    if (text.toLowerCase().startsWith("group ")) {
      if (!isGroupChat(ctx)) {
        await ctx.reply("«group» работает только внутри группы.");
        return;
      }
      scope = "group";
      text = text.slice(6).trim();
    }

    const parsed = learning.parseLearnInput(text);
    if (!parsed.content) {
      await ctx.reply("Укажи, чему обучить. Пример: /learn rule Отвечай на русском");
      return;
    }

    const item = learning.addKnowledge(userId, parsed.content, {
      category: parsed.category,
      scope,
      chatId: ctx.chat?.id,
    });

    const scopeLabel = scope === "group" ? " (для этой группы)" : "";
    await ctx.reply(`📚 Выучил #${item.id} [${parsed.category}]${scopeLabel}:\n${parsed.content}`);
  });

  bot.command("knowledge", async (ctx) => {
    const userId = ctx.from!.id;
    const items = learning.getKnowledge(userId, ctx.chat?.id);
    const mode = learning.getUserMode(userId);
    const persona = getPersona(mode);

    await ctx.reply(
      `🎭 Режим: ${persona?.name ?? mode}\n\n` +
        `📚 База знаний:\n${learning.formatKnowledgeList(items)}\n\n` +
        `Удалить: /forget 3`
    );
  });

  bot.command("forget", async (ctx) => {
    const userId = ctx.from!.id;
    const id = Number(ctx.match?.trim());
    if (!id) {
      await ctx.reply("Укажи номер: /forget 2");
      return;
    }

    const ok = learning.deleteKnowledge(userId, id, ctx.chat?.id);
    await ctx.reply(ok ? `🗑 Удалено #${id}` : `Запись #${id} не найдена`);
  });

  bot.command("mode", async (ctx) => {
    const arg = ctx.match?.trim().toLowerCase();
    const userId = ctx.from!.id;

    if (!arg) {
      const current = learning.getUserMode(userId);
      await ctx.reply(
        `🎭 Текущий режим: ${getPersona(current)?.name ?? current}\n\n` +
          `Доступные режимы:\n${formatPersonasList()}`
      );
      return;
    }

    const persona = getPersona(arg);
    if (!persona) {
      const ids = PERSONAS.map((p) => p.id).join(", ");
      await ctx.reply(`Неизвестный режим. Доступны: ${ids}`);
      return;
    }

    learning.setUserMode(userId, persona.id);
    await ctx.reply(`🎭 Режим: ${persona.name}\n${persona.description}`);
  });
}