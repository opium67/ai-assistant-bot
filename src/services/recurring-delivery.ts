import type { Api } from "grammy";
import { config } from "../config.js";
import type { RecurringReminder } from "./recurring-reminders.js";
import {
  getDueRecurringReminders,
  markRecurringFired,
} from "./recurring-reminders.js";
import { privateChatHint } from "./reminder-delivery.js";

function todayKey(timezone: string): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: timezone });
}

export async function sendRecurringReminder(
  api: Api,
  item: RecurringReminder,
  timezone: string
): Promise<boolean> {
  const targetChatId = item.deliver_chat_id ?? item.user_id;
  const body = `🔁 Повторяющееся напоминание #${item.id}:\n${item.text}`;

  try {
    await api.sendMessage(targetChatId, body);
    markRecurringFired(item.id, todayKey(timezone));
    return true;
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "error_code" in error &&
      (error as { error_code: number }).error_code;

    if (!item.deliver_chat_id && code === 403) {
      markRecurringFired(item.id, todayKey(timezone));
      const failMsg =
        `⚠️ Повтор #${item.id} не доставлено — нет /start в личке.\n` +
        `📝 «${item.text}»\n${privateChatHint()}`;

      const notify = new Set<number>();
      if (item.source_chat_id) notify.add(item.source_chat_id);
      if (item.created_by) notify.add(item.created_by);

      for (const chatId of notify) {
        try {
          await api.sendMessage(chatId, failMsg);
        } catch {
          /* ignore */
        }
      }
    }

    console.error(`Recurring #${item.id} delivery failed:`, error);
    return false;
  }
}

export async function processDueRecurringReminders(api: Api): Promise<void> {
  const now = new Date();
  const due = getDueRecurringReminders(now, config.timezone);
  for (const item of due) {
    await sendRecurringReminder(api, item, config.timezone);
  }
}