import type { Bot, Context } from "grammy";
import { InlineKeyboard } from "grammy";
import * as tasks from "../services/tasks.js";
import { config } from "../config.js";
import type { Task } from "../types/index.js";

const PAGE_SIZE = 8;

function dueLabel(due: string | null): string {
  if (!due) return "";
  const [, m, d] = due.split("-");
  return ` 📅${d}.${m}`;
}

function isOverdue(due: string | null): boolean {
  if (!due) return false;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: config.timezone });
  return due < today;
}

export function buildTasksListKeyboard(
  pageTasks: Task[],
  page: number,
  total: number
): InlineKeyboard {
  const kb = new InlineKeyboard();

  for (const task of pageTasks) {
    const label = `⬜ ${task.text.slice(0, 36)}${dueLabel(task.due_date)}`;
    kb.text(label, `task_info:${task.id}`).row();
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (totalPages > 1) {
    if (page > 0) kb.text("◀️", `tasks_page:${page - 1}`);
    kb.text(`${page + 1}/${totalPages}`, "noop");
    if (page < totalPages - 1) kb.text("▶️", `tasks_page:${page + 1}`);
  }

  return kb;
}

function buildTaskActionsKeyboard(taskId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Выполнено", `task_done:${taskId}`)
    .text("🗑 Удалить", `task_del:${taskId}`)
    .row()
    .text("◀️ К задачам", "tasks_list");
}

export async function sendTasksInlineList(
  ctx: Context,
  userId: number,
  page = 0,
  editMessageId?: number
): Promise<void> {
  const all = tasks.getOpenTasks(userId);
  const total = all.length;
  const start = page * PAGE_SIZE;
  const pageTasks = all.slice(start, start + PAGE_SIZE);

  if (total === 0) {
    const text = "📋 <b>Задачи</b>\n\nАктивных задач нет. Добавь через меню или /addtask";
    if (editMessageId && ctx.chat) {
      await ctx.api.editMessageText(ctx.chat.id, editMessageId, text, { parse_mode: "HTML" });
    } else {
      await ctx.reply(text, { parse_mode: "HTML" });
    }
    return;
  }

  const lines = [`📋 <b>Активные задачи (${total})</b>\n`];
  for (const t of pageTasks) {
    const mark = isOverdue(t.due_date) ? "🔴" : "🟡";
    const due = t.due_date ? ` <i>(до ${t.due_date.split("-").reverse().slice(0, 2).join(".")})</i>` : "";
    lines.push(`${mark} ${t.text}${due}`);
  }

  const text = lines.join("\n");
  const keyboard = buildTasksListKeyboard(pageTasks, page, total);

  if (editMessageId && ctx.chat) {
    await ctx.api.editMessageText(ctx.chat.id, editMessageId, text, {
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
  } else {
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
  }
}

export function registerTaskInlineHandlers(bot: Bot<Context>): void {
  bot.callbackQuery(/^tasks_page:(\d+)$/, async (ctx) => {
    if (!ctx.from) return;
    const page = Number(ctx.match![1]);
    await ctx.answerCallbackQuery();
    await sendTasksInlineList(ctx, ctx.from.id, page, ctx.callbackQuery.message?.message_id);
  });

  bot.callbackQuery("tasks_list", async (ctx) => {
    if (!ctx.from) return;
    await ctx.answerCallbackQuery();
    await sendTasksInlineList(ctx, ctx.from.id, 0, ctx.callbackQuery.message?.message_id);
  });

  bot.callbackQuery(/^task_info:(\d+)$/, async (ctx) => {
    if (!ctx.from) return;
    const taskId = Number(ctx.match![1]);
    const list = tasks.getOpenTasks(ctx.from.id);
    const task = list.find((t) => t.id === taskId);
    await ctx.answerCallbackQuery();

    if (!task || !ctx.callbackQuery.message) {
      await ctx.answerCallbackQuery({ text: "Задача не найдена", show_alert: true });
      return;
    }

    const due = task.due_date
      ? `\n📅 Дедлайн: ${task.due_date.split("-").reverse().join(".")}`
      : "";

    await ctx.editMessageText(
      `📋 <b>Задача #${task.id}</b>\n\n${task.text}${due}`,
      {
        parse_mode: "HTML",
        reply_markup: buildTaskActionsKeyboard(taskId),
      }
    );
  });

  bot.callbackQuery(/^task_done:(\d+)$/, async (ctx) => {
    if (!ctx.from) return;
    const taskId = Number(ctx.match![1]);
    const ok = tasks.completeTask(ctx.from.id, taskId);
    await ctx.answerCallbackQuery(ok ? "✅ Готово" : "Не найдена");
    await sendTasksInlineList(ctx, ctx.from.id, 0, ctx.callbackQuery.message?.message_id);
  });

  bot.callbackQuery(/^task_del:(\d+)$/, async (ctx) => {
    if (!ctx.from) return;
    const taskId = Number(ctx.match![1]);
    const ok = tasks.deleteTask(ctx.from.id, taskId);
    await ctx.answerCallbackQuery(ok ? "🗑 Удалено" : "Не найдена");
    await sendTasksInlineList(ctx, ctx.from.id, 0, ctx.callbackQuery.message?.message_id);
  });

  bot.callbackQuery("noop", async (ctx) => {
    await ctx.answerCallbackQuery();
  });
}