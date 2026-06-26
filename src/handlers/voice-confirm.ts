import type { Bot, Context } from "grammy";
import { InlineKeyboard } from "grammy";
import * as tasks from "../services/tasks.js";
import * as reminders from "../services/reminders.js";
import * as notes from "../services/notes.js";
import {
  clearPendingClarify,
  clearPendingDelete,
  getPendingClarify,
  getPendingDelete,
  needsDeleteConfirmation,
  setPendingClarify,
  setPendingDelete,
  type PendingDeleteEntity,
} from "../services/voice-pending.js";
import { handleSmartChat } from "../services/smart-assistant.js";
import * as memory from "../services/memory.js";
import { sanitizeAssistantReply } from "../utils/reply-format.js";

const ENTITY_LABELS: Record<PendingDeleteEntity, string> = {
  task: "задачу",
  reminder: "напоминание",
  note: "заметку",
};

function buildConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Да, удалить", "voice_confirm:yes")
    .text("❌ Нет", "voice_confirm:no");
}

function truncatePreview(text: string, max = 120): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export async function askDeleteConfirmation(
  ctx: Context,
  entity: PendingDeleteEntity,
  userId: number,
  targetId: number,
  preview: string
): Promise<void> {
  const chatId = ctx.chat!.id;
  const label = ENTITY_LABELS[entity];

  setPendingDelete(userId, {
    entity,
    userId,
    chatId,
    targetId,
    preview,
  });

  const short = truncatePreview(preview);
  await ctx.reply(
    `⚠️ Удалить ${label} #${targetId}?\n\n«${short}»`,
    { reply_markup: buildConfirmKeyboard() }
  );
}

function executeConfirmedDelete(
  userId: number,
  entity: PendingDeleteEntity,
  targetId: number
): string {
  switch (entity) {
    case "task": {
      const task = tasks.getOpenTaskById(userId, targetId);
      if (!task) return `Задача #${targetId} не найдена`;
      tasks.deleteTask(userId, targetId);
      return `🗑 Задача #${targetId} удалена:\n${task.text}`;
    }
    case "reminder": {
      const result = reminders.deleteReminderByTarget(userId, { id: targetId });
      return reminders.formatReminderDeleteReply(result);
    }
    case "note": {
      const result = notes.deleteNoteByTarget(userId, { id: targetId });
      return notes.formatNoteDeleteReply(result);
    }
  }
}

export async function handleTaskDeleteWithConfirmation(
  ctx: Context,
  userId: number,
  opts: { id?: number; query?: string }
): Promise<string> {
  const resolved = tasks.resolveOpenTaskForDelete(userId, opts);
  if (!resolved.ok) return tasks.formatTaskDeleteReply(resolved);

  if (needsDeleteConfirmation(opts)) {
    await askDeleteConfirmation(
      ctx,
      "task",
      userId,
      resolved.task.id,
      resolved.task.text
    );
    return "⚠️ Подтверждение удаления — выбери кнопку выше.";
  }

  tasks.deleteTask(userId, resolved.task.id);
  return tasks.formatTaskDeleteReply(resolved);
}

export async function handleReminderDeleteWithConfirmation(
  ctx: Context,
  userId: number,
  opts: { id?: number; query?: string }
): Promise<string> {
  const resolved = reminders.resolveReminderForDelete(userId, opts);
  if (!resolved.ok) return reminders.formatReminderDeleteReply(resolved);

  if (needsDeleteConfirmation(opts)) {
    await askDeleteConfirmation(
      ctx,
      "reminder",
      userId,
      resolved.reminder.id,
      resolved.reminder.text
    );
    return "⚠️ Подтверждение удаления — выбери кнопку выше.";
  }

  reminders.deleteReminderById(userId, resolved.reminder.id);
  return reminders.formatReminderDeleteReply(resolved);
}

export async function handleNoteDeleteWithConfirmation(
  ctx: Context,
  userId: number,
  opts: { id?: number | "last"; query?: string }
): Promise<string> {
  const resolved = notes.resolveNoteForDelete(userId, opts);
  if (!resolved.ok) return notes.formatNoteDeleteReply(resolved);

  if (needsDeleteConfirmation(opts)) {
    await askDeleteConfirmation(
      ctx,
      "note",
      userId,
      resolved.note.id,
      resolved.note.text
    );
    return "⚠️ Подтверждение удаления — выбери кнопку выше.";
  }

  notes.deleteNote(userId, resolved.note.id);
  return notes.formatNoteDeleteReply(resolved);
}

export async function askVoiceClarification(
  ctx: Context,
  userId: number,
  transcript: string
): Promise<void> {
  setPendingClarify(userId, transcript, ctx.chat!.id);
  const keyboard = new InlineKeyboard()
    .text("🤖 Да, как вопрос", "voice_clarify:chat")
    .text("❌ Отмена", "voice_clarify:cancel");

  await ctx.reply(
    `🎙 Услышал: «${transcript}»\n\n` +
      `Похоже на команду, но не разобрал точно.\n` +
      `Обработать как обычный вопрос к Grok?`,
    { reply_markup: keyboard }
  );
}

export function registerVoiceConfirmHandlers(bot: Bot<Context>): void {
  bot.callbackQuery(/^voice_clarify:(chat|cancel)$/, async (ctx) => {
    if (!ctx.from) return;
    const userId = ctx.from.id;
    const choice = ctx.match![1];
    const pending = getPendingClarify(userId);

    await ctx.answerCallbackQuery();
    clearPendingClarify(userId);

    if (!pending) {
      await ctx.reply("⏱ Запрос устарел. Повтори голосом или текстом.");
      return;
    }

    if (choice === "cancel") {
      await ctx.reply("Ок, отменено. Повтори команду точнее.");
      return;
    }

    const thinking = await ctx.reply("🤖 Grok думает...");
    const result = await handleSmartChat(ctx, userId, pending.transcript, {
      thinkingId: thinking.message_id,
      knowledgeScope: "user",
    });
    memory.saveMessage(userId, "user", pending.transcript);
    memory.saveMessage(userId, "assistant", sanitizeAssistantReply(result.reply));
  });

  bot.callbackQuery(/^voice_confirm:(yes|no)$/, async (ctx) => {
    if (!ctx.from) return;

    const userId = ctx.from.id;
    const choice = ctx.match![1];
    const pending = getPendingDelete(userId);

    await ctx.answerCallbackQuery();

    if (!pending) {
      await ctx.reply("⏱ Запрос на удаление устарел. Повтори команду.");
      return;
    }

    clearPendingDelete(userId);

    if (choice === "no") {
      await ctx.reply("❌ Удаление отменено.");
      return;
    }

    const reply = executeConfirmedDelete(userId, pending.entity, pending.targetId);
    await ctx.reply(reply);
  });
}