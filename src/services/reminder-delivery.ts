import type { Api, Context } from "grammy";
import { getBotUsername } from "../bot-info.js";
import type { Reminder } from "../types/index.js";
import * as reminders from "./reminders.js";

export type DeliveryChoice = "private" | "here";

function isGroupChat(ctx: Context): boolean {
  return ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";
}

export function parseDeliveryChoice(text: string): DeliveryChoice | null {
  const t = text.trim().toLowerCase();

  if (/^(?:в\s+)?лс$|^личк[ауе]?$|^в\s+личк[ауе]?$|^личные$|^private$|^dm$|^в\s+личные$/i.test(t)) {
    return "private";
  }

  if (/^сюда$|^здесь$|^тут$|^here$|^в\s+групп[уе]?$|^групп[ауе]?$|^в\s+этот\s+чат$|^сюда\s+же$/i.test(t)) {
    return "here";
  }

  return null;
}

export function deliveryLabel(choice: DeliveryChoice): string {
  return choice === "here" ? "в этот чат" : "в личные сообщения";
}

export async function askDeliveryChoice(
  ctx: Context,
  when: string,
  text: string
): Promise<void> {
  await ctx.reply(
    `⏰ Напоминание на ${when}:\n«${text}»\n\n` +
      `Куда прислать?\n` +
      `📩 **в лс** — в личные сообщения\n` +
      `💬 **сюда** — в этот чат\n\n` +
      `Отмена: напиши «отмена»`
  );
}

export async function askTeamDeliveryChoice(
  ctx: Context,
  targetLabel: string,
  when: string,
  text: string
): Promise<void> {
  await ctx.reply(
    `⏰ Напоминание для ${targetLabel} на ${when}:\n«${text}»\n\n` +
      `Куда прислать ему/ей?\n` +
      `📩 **в лс** — в личку человеку\n` +
      `💬 **сюда** — в этот чат\n\n` +
      `Отмена: напиши «отмена»`
  );
}

export function privateChatHint(): string {
  const bot = getBotUsername();
  return bot
    ? `Напиши боту в личку /start: @${bot}`
    : "Напиши боту в личку /start";
}

export async function confirmReminderCreated(
  ctx: Context,
  id: number,
  when: string,
  text: string,
  choice: DeliveryChoice
): Promise<void> {
  const userId = ctx.from!.id;
  const where = deliveryLabel(choice);
  const summary =
    `✅ Напоминание #${id} на ${when}\n` +
    `📝 ${text}\n` +
    `📬 Пришлю: ${where}`;

  if (choice === "private" && isGroupChat(ctx)) {
    try {
      await ctx.api.sendMessage(
        userId,
        `🔔 Напоминание #${id} на ${when}:\n${text}\n\nПришлю в личку.`
      );
      await ctx.reply(summary);
      return;
    } catch {
      await ctx.reply(
        `⚠️ Напоминание #${id} записано, но не могу написать в личку.\n` +
          `${privateChatHint()} — иначе напоминание не дойдёт.`
      );
      return;
    }
  }

  await ctx.reply(summary);
}

export async function confirmTeamReminderCreated(
  ctx: Context,
  id: number,
  targetLabel: string,
  when: string,
  text: string,
  choice: DeliveryChoice
): Promise<void> {
  const where = deliveryLabel(choice);
  await ctx.reply(
    `✅ Напоминание #${id} для ${targetLabel}\n` +
      `⏰ ${when}\n📝 ${text}\n📬 Пришлю: ${where}`
  );
}

export async function sendDueReminder(
  api: Api,
  reminder: Reminder,
  timezone: string
): Promise<boolean> {
  const when = new Date(reminder.remind_at).toLocaleString("ru-RU", {
    timeZone: timezone,
  });

  const targetChatId = reminder.deliver_chat_id ?? reminder.user_id;
  const body = `🔔 Напоминание #${reminder.id} (${when}):\n${reminder.text}`;

  try {
    await api.sendMessage(targetChatId, body);
    return true;
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "error_code" in error &&
      (error as { error_code: number }).error_code;

    if (!reminder.deliver_chat_id && code === 403) {
      console.error(
        `Reminder #${reminder.id}: user ${reminder.user_id} не открыл личку с ботом`
      );
      reminders.markReminderDeliveryFailed(reminder.id);

      const failMsg =
        `⚠️ Напоминание #${reminder.id} не доставлено — человек не написал боту /start в личке.\n` +
        `📝 «${reminder.text}»\n` +
        privateChatHint();

      const notifyChats = new Set<number>();
      if (reminder.source_chat_id) notifyChats.add(reminder.source_chat_id);
      if (reminder.created_by) notifyChats.add(reminder.created_by);

      for (const chatId of notifyChats) {
        try {
          await api.sendMessage(chatId, failMsg);
        } catch {
          /* ignore */
        }
      }

      return false;
    }

    console.error(`Reminder #${reminder.id} delivery failed:`, error);
    return false;
  }
}