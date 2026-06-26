import type { Api } from "grammy";
import { config } from "../config.js";
import * as people from "./people.js";
import * as tasks from "./tasks.js";
import { db } from "../db/database.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS deadline_notify_log (
    user_id INTEGER NOT NULL,
    sent_date TEXT NOT NULL,
    PRIMARY KEY (user_id, sent_date)
  );
`);

function todayKey(timezone: string): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: timezone });
}

function wasSentToday(userId: number, timezone: string): boolean {
  return Boolean(
    db
      .prepare(`SELECT 1 FROM deadline_notify_log WHERE user_id = ? AND sent_date = ?`)
      .get(userId, todayKey(timezone))
  );
}

function markSent(userId: number, timezone: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO deadline_notify_log (user_id, sent_date) VALUES (?, ?)`
  ).run(userId, todayKey(timezone));
}

export async function runDeadlineNotifications(api: Api): Promise<number> {
  const timezone = config.timezone;
  let sent = 0;

  for (const person of people.listPeople(50)) {
    if (wasSentToday(person.telegram_id, timezone)) continue;

    const today = tasks.getTasksDueToday(person.telegram_id, timezone);
    const tomorrow = tasks.getTasksDueTomorrow(person.telegram_id, timezone);
    if (today.length === 0 && tomorrow.length === 0) continue;

    const lines = ["📅 <b>Дедлайны задач</b>", ""];
    const todayBlock = tasks.formatDueTasksBlock("Сегодня", today);
    const tomorrowBlock = tasks.formatDueTasksBlock("Завтра", tomorrow);
    if (todayBlock) lines.push(todayBlock);
    if (tomorrowBlock) lines.push("", tomorrowBlock);

    try {
      await api.sendMessage(person.telegram_id, lines.join("\n"), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
      markSent(person.telegram_id, timezone);
      sent++;
    } catch {
      /* skip */
    }
  }

  return sent;
}