import type { Bot, Context } from "grammy";
import * as tasks from "../services/tasks.js";
import * as reminders from "../services/reminders.js";
import * as pendingReminders from "../services/pending-reminders.js";
import * as memory from "../services/memory.js";
import * as learning from "../services/learning.js";
import { config } from "../config.js";
import { getGroupUsageHint } from "../utils/group-trigger.js";
import { canRequestShutdown, tryHandleShutdown } from "../services/shutdown.js";
import { showMainMenu } from "./menu.js";
import {
  addToWatchlist,
  formatWatchlist,
  getWatchlist,
  removeFromWatchlist,
} from "../services/watchlist.js";
import { formatStats, findAcrossData, buildExportXlsx } from "../services/stats-export.js";
import { sendTasksInlineList } from "./task-inline.js";
import { isGroqSttAvailable } from "../services/groq-stt.js";
import { formatModelPoolStatus } from "../services/model-pool.js";
import { fetchIkeaPlSearch, formatIkeaLinkedReply } from "../services/ikea-pl-search.js";
import { InputFile } from "grammy";
import { getAiHealthStatus, formatAiHealthStatus } from "../services/ai-health.js";

export function registerCommands(bot: Bot<Context>): void {
  bot.command("start", async (ctx) => {
    const name = ctx.from?.first_name ?? "друг";

    if (ctx.chat?.type === "private") {
      await showMainMenu(
        ctx,
        `Привет, ${name}! Я твой ИИ-ассистент на Grok.\n\n` +
          `Выбери раздел в меню ниже — или просто напиши запрос.\n` +
          `/help — полная справка · /menu — открыть меню`
      );
      return;
    }

    await ctx.reply(
      `Привет, ${name}! Я твой персональный ИИ-ассистент на Grok.\n\n` +
        `В группе — только пинги коллег.\n` +
        `Задачи, вопросы и напоминания — в личке.\n\n` +
        getGroupUsageHint(ctx.me?.username)
    );
  });

  bot.command("ping", async (ctx) => {
    const chatType = ctx.chat?.type ?? "unknown";
    await ctx.reply(`pong! Бот в сети. Чат: ${chatType}`);
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      `📖 Справка\n\n` +
        `${getGroupUsageHint(ctx.me?.username)}\n\n` +
        `Задачи:\n` +
        `/tasks — показать открытые задачи\n` +
        `/addtask Позвонить клиенту\n` +
        `/done 2 — отметить задачу выполненной\n` +
        `/deltask 2 — удалить задачу\n\n` +
        `Напоминания:\n` +
        `/remind 18:00 встреча\n` +
        `/remind 25.06.2026 10:00 звонок\n` +
        `/reminders — список напоминаний\n` +
        `/cancelreminder 2 — удалить напоминание\n` +
        `«мои напоминания» — то же текстом\n\n` +
        `Факты без обучения:\n` +
        `• Какая погода / курс доллара / какое сегодня число\n` +
        `• Ссылка или артикул IKEA — подскажу что делать\n\n` +
        `Обучение:\n` +
        `/learn rule Всегда отвечай кратко\n` +
        `/learn business Продаём мебель под заказ\n` +
        `/knowledge — что выучил\n` +
        `/mode writer — режим копирайтера\n` +
        `«Запомни, что я работаю в IKEA»\n\n` +
        `Калькулятор и интернет:\n` +
        `• Посчитай 1500 * 1.2 + 200\n` +
        `• Уточни в интернете курс евро\n` +
        `• Найди в интернете новости IKEA Польша\n\n` +
        `Примеры запросов:\n` +
        `• Переведи это письмо на английский\n` +
        `• Напиши пост про новую коллекцию\n` +
        `• Объясни, как работает DNS простыми словами\n` +
        `• Добавь задачу: подготовить отчёт до пятницы\n\n` +
        `Grandis / IKEA:\n` +
        `/watch BILLY — отслеживать цену IKEA PL\n` +
        `/watchlist — список отслеживания\n` +
        `/stats — статистика\n` +
        `/find текст — поиск в задачах и заметках\n` +
        `/export — выгрузка CSV\n\n` +
        `Медиа:\n` +
        `🎙 голос — Groq Whisper, ответы Grok\n` +
        `📷 фото IKEA — Grok vision + поиск ikea.com/pl`
    );
  });

  bot.command("status", async (ctx) => {
    const thinking = await ctx.reply("📡 Проверяю Grok и Groq...");
    try {
      const health = await getAiHealthStatus();
      await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
      await ctx.reply(formatAiHealthStatus(health), { parse_mode: "HTML" });
    } catch (error) {
      await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
      const msg = error instanceof Error ? error.message : "Ошибка";
      await ctx.reply(`❌ Не удалось проверить статус: ${msg}`);
    }
  });

  bot.command("ai", async (ctx) => {
    const groq = isGroqSttAvailable() ? "✅ Groq (только голос)" : "❌ Groq — нет ключа";
    const grok =
      config.grokBackend === "subscription"
        ? "✅ Grok подписка (grok login)"
        : config.grokApiKey
          ? "✅ Grok API"
          : "❌ Grok не настроен";

    await ctx.reply(
      `🧠 <b>AI-режим</b>\n\n` +
        `${grok} — тексты, фото, команды\n` +
        `${groq} — только голос (Whisper)\n\n` +
        `${formatModelPoolStatus()}`,
      { parse_mode: "HTML" }
    );
  });

  bot.command("tasks", async (ctx) => {
    const userId = ctx.from!.id;
    await sendTasksInlineList(ctx, userId);
  });

  bot.command("addtask", async (ctx) => {
    const userId = ctx.from!.id;
    const text = ctx.match?.trim();
    if (!text) {
      await ctx.reply("Укажи текст: /addtask Купить молоко\nС дедлайном: /addtask до 25.06 отчёт");
      return;
    }
    const dueMatch = text.match(/^(?:до\s+(\S+)\s+)(.+)$/i);
    const due = dueMatch ? tasks.parseDueDate(dueMatch[1]) : null;
    const body = dueMatch ? dueMatch[2].trim() : text;
    const task = tasks.addTask(userId, body, due);
    const dueStr = task.due_date ? ` (до ${task.due_date})` : "";
    await ctx.reply(`✅ Задача #${task.id} добавлена${dueStr}: ${task.text}`);
  });

  bot.command(["deltask", "deletetask"], async (ctx) => {
    const userId = ctx.from!.id;
    const taskId = Number(ctx.match?.trim());
    if (!taskId) {
      await ctx.reply("Укажи номер: /deltask 1");
      return;
    }
    const ok = tasks.deleteTask(userId, taskId);
    await ctx.reply(ok ? `🗑 Задача #${taskId} удалена` : `Задача #${taskId} не найдена`);
  });

  bot.command("done", async (ctx) => {
    const userId = ctx.from!.id;
    const taskId = Number(ctx.match?.trim());
    if (!taskId) {
      await ctx.reply("Укажи номер: /done 1");
      return;
    }
    const ok = tasks.completeTask(userId, taskId);
    await ctx.reply(ok ? `✅ Задача #${taskId} выполнена` : `Задача #${taskId} не найдена`);
  });

  bot.command(["cancelreminder", "delreminder"], async (ctx) => {
    const userId = ctx.from!.id;
    const reminderId = Number(ctx.match?.trim());
    if (!reminderId) {
      await ctx.reply("Укажи номер: /cancelreminder 1");
      return;
    }
    const ok = reminders.deleteReminder(userId, reminderId);
    await ctx.reply(
      ok
        ? `🗑 Напоминание #${reminderId} удалено`
        : `Напоминание #${reminderId} не найдено (или уже сработало)`
    );
  });

  bot.command("reminders", async (ctx) => {
    const userId = ctx.from!.id;
    await ctx.reply(reminders.buildRemindersReply(userId, config.timezone));
  });

  bot.command("remind", async (ctx) => {
    const userId = ctx.from!.id;
    const input = ctx.match?.trim();
    if (!input) {
      await ctx.reply(
        "Формат:\n/remind 15:30 купить молоко\n/remind 25.06 10:00 звонок\n/remind 25.06.2026 10:00 встреча"
      );
      return;
    }

    const parsed = reminders.parseReminderInput(input, config.timezone);
    if (!parsed) {
      await ctx.reply(
        "Не понял время. Примеры:\n" +
          "/remind 15:30 купить молоко\n" +
          "/remind 25.06 10:00 звонок\n\n" +
          "Или текстом:\n" +
          "«напомни в 18:00 ужин»\n" +
          "«напомни через 30 мин позвонить»"
      );
      return;
    }

    await pendingReminders.startPendingReminder(ctx, parsed.text, parsed.date);
  });

  bot.command("memory", async (ctx) => {
    const userId = ctx.from!.id;
    const legacy = memory.getUserFacts(userId);
    const knowledge = learning.getKnowledge(userId, ctx.chat?.id);

    if (legacy.length === 0 && knowledge.length === 0) {
      await ctx.reply("Пока ничего не запомнил. Скажи: «Запомни, что ...»");
      return;
    }

    const parts: string[] = ["🧠 Память:"];

    if (knowledge.length > 0) {
      parts.push("", "📚 База знаний:", learning.formatKnowledgeList(knowledge));
      parts.push("", "Удалить: /forget N");
    }

    if (legacy.length > 0) {
      parts.push("", "📝 Старые записи:");
      parts.push(legacy.map((f) => `• ${f.fact}`).join("\n"));
    }

    await ctx.reply(parts.join("\n"));
  });

  bot.command("clear", async (ctx) => {
    const userId = ctx.from!.id;
    memory.clearChatHistory(userId);
    await ctx.reply("История чата очищена. Долгая память сохранена.");
  });

  bot.command(["sleep", "stop"], async (ctx) => {
    if (!ctx.from || !canRequestShutdown(ctx.from.id)) {
      await ctx.reply("⛔ Выключение доступно только теху.");
      return;
    }
    await tryHandleShutdown(ctx, "пора домой");
  });

  bot.command("wake", async (ctx) => {
    if (!ctx.from || !canRequestShutdown(ctx.from.id)) {
      await ctx.reply("⛔ Команда только для теха.");
      return;
    }
    await tryHandleShutdown(ctx, "просыпайся");
  });

  bot.command("stats", async (ctx) => {
    const userId = ctx.from!.id;
    await ctx.reply(formatStats(userId, config.timezone), { parse_mode: "HTML" });
  });

  bot.command("find", async (ctx) => {
    const userId = ctx.from!.id;
    const query = ctx.match?.trim() ?? "";
    await ctx.reply(findAcrossData(userId, query));
  });

  bot.command("export", async (ctx) => {
    const userId = ctx.from!.id;
    const thinking = await ctx.reply("📤 Собираю Excel...");
    try {
      const xlsx = await buildExportXlsx(userId);
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
      await ctx.replyWithDocument(
        new InputFile(xlsx, `grandis_export_${date}.xlsx`),
        { caption: "📤 Экспорт задач и заметок (Excel)" }
      );
    } catch (error) {
      await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
      const msg = error instanceof Error ? error.message : "Ошибка";
      await ctx.reply(`❌ Экспорт не удался: ${msg}`);
    }
  });

  bot.command("watchlist", async (ctx) => {
    const userId = ctx.from!.id;
    const list = getWatchlist(userId);
    await ctx.reply(`👁 IKEA Watchlist\n\n${formatWatchlist(list)}`);
  });

  bot.command("watch", async (ctx) => {
    const userId = ctx.from!.id;
    const query = ctx.match?.trim();
    if (!query) {
      await ctx.reply("Формат: /watch BILLY или /watch 12345678");
      return;
    }

    const thinking = await ctx.reply("🔍 Ищу на IKEA Poland...");
    const search = await fetchIkeaPlSearch(query);
    const reply = formatIkeaLinkedReply(query, search);
    await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});

    const priceMatch = reply.match(/💰\s*(\d+)\s*PLN/i) ?? reply.match(/(\d+[.,]?\d*)\s*(?:PLN|zł)/i);
    const price = priceMatch ? Number(priceMatch[1].replace(",", ".")) : null;

    const item = addToWatchlist(userId, query, { price: price ?? undefined });
    await ctx.reply(
      `👁 Добавлено в watchlist #${item.id}\n\n${reply}`,
      { link_preview_options: { is_disabled: true } }
    );
  });

  bot.command("unwatch", async (ctx) => {
    const userId = ctx.from!.id;
    const id = Number(ctx.match?.trim());
    if (!id) {
      await ctx.reply("Формат: /unwatch 3");
      return;
    }
    const ok = removeFromWatchlist(userId, id);
    await ctx.reply(ok ? `🗑 Убрал из watchlist #${id}` : `Запись #${id} не найдена`);
  });
}