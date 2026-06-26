import type { Context } from "grammy";
import { db } from "../db/database.js";
import { config } from "../config.js";
import * as people from "./people.js";
import * as reminders from "./reminders.js";
import {
  askDeliveryChoice,
  askTeamDeliveryChoice,
  confirmReminderCreated,
  confirmTeamReminderCreated,
  parseDeliveryChoice,
  privateChatHint,
} from "./reminder-delivery.js";
import {
  getResponseChatId,
  isGroupChat,
  prepareDmContext,
  replyInTargetChat,
  shouldRedirectToDm,
} from "../utils/chat-target.js";

export interface PendingReminder {
  user_id: number;
  source_chat_id: number;
  text: string;
  remind_at: string;
  target_user_id: number | null;
  created_at: string;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_reminders (
    user_id INTEGER NOT NULL,
    source_chat_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    remind_at TEXT NOT NULL,
    target_user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, source_chat_id)
  );
`);

try {
  db.exec(`ALTER TABLE pending_reminders ADD COLUMN target_user_id INTEGER`);
} catch {
  /* column already exists */
}

function getPending(userId: number, chatId: number): PendingReminder | undefined {
  return db
    .prepare(
      `SELECT user_id, source_chat_id, text, remind_at, target_user_id, created_at
       FROM pending_reminders
       WHERE user_id = ? AND source_chat_id = ?`
    )
    .get(userId, chatId) as PendingReminder | undefined;
}

export function savePending(
  userId: number,
  chatId: number,
  text: string,
  remindAt: Date,
  targetUserId: number | null = null
): void {
  db.prepare(
    `INSERT INTO pending_reminders (user_id, source_chat_id, text, remind_at, target_user_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, source_chat_id) DO UPDATE SET
       text = excluded.text,
       remind_at = excluded.remind_at,
       target_user_id = excluded.target_user_id,
       created_at = datetime('now')`
  ).run(userId, chatId, text.trim(), remindAt.toISOString(), targetUserId);
}

export function clearPending(userId: number, chatId: number): void {
  db.prepare(
    `DELETE FROM pending_reminders WHERE user_id = ? AND source_chat_id = ?`
  ).run(userId, chatId);
}

export function hasPending(userId: number, chatId: number): boolean {
  return Boolean(getPending(userId, chatId));
}

export async function startPendingReminder(
  ctx: Context,
  text: string,
  remindAt: Date
): Promise<void> {
  const userId = ctx.from!.id;
  const chatId = ctx.chat!.id;
  const when = remindAt.toLocaleString("ru-RU", { timeZone: config.timezone });

  const responseChat = getResponseChatId(ctx);
  const forceGroup =
    isGroupChat(ctx) && responseChat === chatId && responseChat !== userId;

  if (shouldRedirectToDm(ctx) && !forceGroup) {
    const dmCtx = prepareDmContext(ctx);
    const item = reminders.addReminder(userId, text, remindAt, null, null, chatId);
    await confirmReminderCreated(dmCtx, item.id, when, text, "private");
    return;
  }

  if (forceGroup) {
    const item = reminders.addReminder(userId, text, remindAt, chatId, null, chatId);
    await confirmReminderCreated(ctx, item.id, when, text, "here");
    return;
  }

  savePending(userId, chatId, text, remindAt, null);
  await askDeliveryChoice(ctx, when, text);
}

export async function startPendingTeamReminder(
  ctx: Context,
  targetUserId: number,
  text: string,
  remindAt: Date
): Promise<void> {
  const userId = ctx.from!.id;
  const chatId = ctx.chat!.id;
  const when = remindAt.toLocaleString("ru-RU", { timeZone: config.timezone });
  const target = people.getPerson(targetUserId);
  const targetLabel = target
    ? people.formatPersonShort(target)
    : `id ${targetUserId}`;

  const replyCtx = shouldRedirectToDm(ctx) ? prepareDmContext(ctx) : ctx;

  if (shouldRedirectToDm(ctx)) {
    const item = reminders.addReminder(
      targetUserId,
      text,
      remindAt,
      null,
      userId,
      chatId
    );
    await confirmTeamReminderCreated(replyCtx, item.id, targetLabel, when, text, "private");
    try {
      await ctx.api.sendMessage(
        targetUserId,
        `🔔 Напоминание #${item.id} на ${when}:\n${text.replace(/^От [^:]+:\s*/, "")}`
      );
    } catch {
      await replyInTargetChat(
        replyCtx,
        `⚠️ Записано, но ${targetLabel} не получит в лс — нет /start у бота.`
      );
    }
    return;
  }

  savePending(userId, chatId, text, remindAt, targetUserId);
  await askTeamDeliveryChoice(replyCtx, targetLabel, when, text);
}

export async function tryFinalizePendingReminder(
  ctx: Context,
  text: string
): Promise<boolean> {
  const userId = ctx.from!.id;
  const chatId = ctx.chat!.id;
  const pending = getPending(userId, chatId);
  if (!pending) return false;

  if (/^отмен[аи]?\s*$/i.test(text.trim())) {
    clearPending(userId, chatId);
    await ctx.reply("❌ Напоминание отменено.");
    return true;
  }

  const choice = parseDeliveryChoice(text);
  if (!choice) return false;

  clearPending(userId, chatId);

  const deliverChatId = choice === "here" ? chatId : null;
  const remindAt = new Date(pending.remind_at);
  const isTeam = Boolean(pending.target_user_id);
  const recipientId = pending.target_user_id ?? userId;

  const item = reminders.addReminder(
    recipientId,
    pending.text,
    remindAt,
    deliverChatId,
    isTeam ? userId : null,
    chatId
  );

  const when = remindAt.toLocaleString("ru-RU", { timeZone: config.timezone });

  if (isTeam && pending.target_user_id) {
    const target = people.getPerson(pending.target_user_id);
    const targetLabel = target
      ? people.formatPersonShort(target)
      : `id ${pending.target_user_id}`;

    await confirmTeamReminderCreated(
      ctx,
      item.id,
      targetLabel,
      when,
      pending.text,
      choice
    );

    if (choice === "private") {
      try {
        const sender = people.senderDisplayName(ctx);
        await ctx.api.sendMessage(
          pending.target_user_id,
          `🔔 ${sender} поставил напоминание #${item.id} на ${when}:\n${pending.text.replace(/^От [^:]+:\s*/, "")}`
        );
      } catch {
        await ctx.reply(
          `⚠️ Напоминание записано, но ${targetLabel} не получит уведомление в лс.\n${privateChatHint()}`
        );
      }
    }

    return true;
  }

  await confirmReminderCreated(ctx, item.id, when, pending.text, choice);
  return true;
}