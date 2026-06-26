import * as memory from "./memory.js";
import * as reminders from "./reminders.js";
import { config } from "../config.js";

export interface ResolvedReminderContext {
  id?: number;
  when?: string;
  text: string;
}

const REMINDER_PATTERNS = [
  /🔔\s*Напоминание\s*#(\d+)\s*\(([^)]+)\):\s*(.+)/i,
  /Напоминание\s*#(\d+)\s*\(([^)]+)\):\s*(.+)/i,
  /✅\s*Напоминание\s*#(\d+)\s+на\s+([^\n]+)\n📝\s*(.+)/i,
  /⏰\s*Напоминание\s+на\s+([^:\n]+):\s*«([^»]+)»/i,
  /⏰\s*Напоминание\s+на\s+([^:\n]+):\s*(.+)/i,
];

function reminderFromDb(userId: number): ResolvedReminderContext | null {
  const row = reminders.getLatestReminderForUser(userId);
  if (!row) return null;

  const when = new Date(row.remind_at).toLocaleString("ru-RU", {
    timeZone: config.timezone,
  });

  return {
    id: row.id,
    when,
    text: row.text,
  };
}

export function extractLastReminderFromHistory(
  userId: number
): ResolvedReminderContext | null {
  const fromDb = reminderFromDb(userId);
  if (fromDb) return fromDb;

  const history = memory.getChatHistory(userId);

  for (let i = history.length - 1; i >= 0; i--) {
    const content = history[i].content;
    for (const pattern of REMINDER_PATTERNS) {
      const match = content.match(pattern);
      if (!match) continue;

      if (match.length >= 4 && match[3]) {
        return {
          id: Number(match[1]) || undefined,
          when: match[2]?.trim(),
          text: match[3].trim().replace(/^«|»$/g, ""),
        };
      }
      if (match.length === 3) {
        return {
          when: match[1]?.trim(),
          text: match[2].trim().replace(/^«|»$/g, ""),
        };
      }
    }
  }

  return null;
}

export function looksLikePostReminderToGroup(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /(?:напомни|напиши|скажи|отправь|передай|сообщи)/i.test(t) &&
    /(?:это|его|её|о\s+напоминани|про\s+напоминани)/i.test(t) &&
    /(?:в\s+)?(?:групп[уе]|чат)/i.test(t)
  );
}

export function isVagueGroupPostTopic(prompt: string): boolean {
  const t = prompt.trim().toLowerCase();
  if (t.length < 3) return true;
  return (
    /^(?:о|про)?\s*напоминани[яеи]?[!.?]*$/i.test(t) ||
    /^(?:это|этом|его)[!.?]*$/i.test(t) ||
    (/напоминани/i.test(t) && t.length < 35)
  );
}

export function buildReminderGroupDraft(reminder: ResolvedReminderContext): string {
  const whenPart = reminder.when ? ` (было на ${reminder.when})` : "";
  return `🔔 Напоминание${whenPart}:\n${reminder.text}`;
}

export function enrichGroupPostPrompt(
  userId: number,
  prompt: string
): { prompt: string; directDraft: string | null } {
  const reminder = extractLastReminderFromHistory(userId);

  if (looksLikePostReminderToGroup(prompt) && reminder) {
    return {
      prompt: `Сообщение для группы о напоминании: «${reminder.text}»${reminder.when ? `, время ${reminder.when}` : ""}`,
      directDraft: buildReminderGroupDraft(reminder),
    };
  }

  if (isVagueGroupPostTopic(prompt) && reminder) {
    return {
      prompt: `Напомни команде в группе: ${reminder.text}${reminder.when ? ` (${reminder.when})` : ""}`,
      directDraft: buildReminderGroupDraft(reminder),
    };
  }

  return { prompt, directDraft: null };
}