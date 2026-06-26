import { db } from "../db/database.js";
import type { Reminder } from "../types/index.js";
import { fuzzyTextMatch } from "../utils/fuzzy-text.js";

export function addReminder(
  userId: number,
  text: string,
  remindAt: Date,
  deliverChatId: number | null = null,
  createdBy: number | null = null,
  sourceChatId: number | null = null
): Reminder {
  const iso = remindAt.toISOString();
  const result = db
    .prepare(
      `INSERT INTO reminders (user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(userId, text.trim(), iso, deliverChatId, createdBy, sourceChatId);

  return getReminderById(Number(result.lastInsertRowid as number | bigint))!;
}

export function getUpcomingReminders(userId: number): Reminder[] {
  return db
    .prepare(
      `SELECT id, user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id, sent, created_at FROM reminders
       WHERE user_id = ? AND sent = 0
       ORDER BY remind_at ASC
       LIMIT 20`
    )
    .all(userId) as unknown as Reminder[];
}

export function getDueReminders(now: Date): Reminder[] {
  return db
    .prepare(
      `SELECT id, user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id, sent, created_at FROM reminders
       WHERE sent = 0 AND remind_at <= ?
       ORDER BY remind_at ASC`
    )
    .all(now.toISOString()) as unknown as Reminder[];
}

export function markReminderSent(id: number): void {
  db.prepare(`UPDATE reminders SET sent = 1 WHERE id = ?`).run(id);
}

export function deleteReminder(userId: number, reminderId: number): boolean {
  const result = db
    .prepare(`DELETE FROM reminders WHERE id = ? AND user_id = ? AND sent = 0`)
    .run(reminderId, userId);
  return Number(result.changes) > 0;
}

export function deleteReminderById(userId: number, reminderId: number): boolean {
  const result = db
    .prepare(`DELETE FROM reminders WHERE id = ? AND user_id = ?`)
    .run(reminderId, userId);
  return Number(result.changes) > 0;
}

export function getRecentReminders(userId: number, limit = 30): Reminder[] {
  return db
    .prepare(
      `SELECT id, user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id, sent, created_at FROM reminders
       WHERE user_id = ?
       ORDER BY remind_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as unknown as Reminder[];
}

export function findRemindersByQuery(userId: number, query: string): Reminder[] {
  const q = query.trim();
  if (!q) return [];

  const upcoming = getUpcomingReminders(userId);
  const byUpcoming = upcoming.filter((r) => fuzzyTextMatch(r.text, q));
  if (byUpcoming.length > 0) return byUpcoming;

  return getRecentReminders(userId).filter((r) => fuzzyTextMatch(r.text, q));
}

export type ReminderDeleteResult =
  | { ok: true; reminder: Reminder; wasSent: boolean }
  | { ok: false; error: "not_found"; hint: string }
  | { ok: false; error: "ambiguous"; reminders: Reminder[]; query: string };

export function resolveReminderForDelete(
  userId: number,
  opts: { id?: number; query?: string }
): ReminderDeleteResult {
  if (opts.id) {
    const reminder = getRecentReminders(userId, 50).find((r) => r.id === opts.id);
    if (reminder) return { ok: true, reminder, wasSent: reminder.sent === 1 };
    return { ok: false, error: "not_found", hint: `Напоминание #${opts.id} не найдено` };
  }

  const query = opts.query?.trim();
  if (!query) {
    return {
      ok: false,
      error: "not_found",
      hint: "Укажи номер или текст: «отмени напоминание 2» / «удали напоминание оплатить коммуналку»",
    };
  }

  const matches = findRemindersByQuery(userId, query);
  if (matches.length === 1) {
    return { ok: true, reminder: matches[0], wasSent: matches[0].sent === 1 };
  }
  if (matches.length === 0) {
    return { ok: false, error: "not_found", hint: `Напоминание «${query}» не найдено` };
  }

  return { ok: false, error: "ambiguous", reminders: matches, query };
}

export function deleteReminderByTarget(
  userId: number,
  opts: { id?: number; query?: string }
): ReminderDeleteResult {
  const resolved = resolveReminderForDelete(userId, opts);
  if (!resolved.ok) return resolved;
  deleteReminderById(userId, resolved.reminder.id);
  return resolved;
}

export function formatReminderDeleteReply(result: ReminderDeleteResult): string {
  if (result.ok) {
    const sentNote = result.wasSent ? " (уже сработало)" : "";
    return `🗑 Напоминание #${result.reminder.id} удалено${sentNote}:\n${result.reminder.text}`;
  }
  if (result.error === "ambiguous") {
    const list = result.reminders
      .map((r) => `#${r.id} — ${r.text}${r.sent ? " ✅" : ""}`)
      .join("\n");
    return (
      `Найдено несколько напоминаний по «${result.query}»:\n\n${list}\n\n` +
      `Уточни номер: «отмени напоминание 3»`
    );
  }
  return result.hint;
}

export function markReminderDeliveryFailed(id: number): void {
  db.prepare(`UPDATE reminders SET sent = 1 WHERE id = ?`).run(id);
}

function getReminderById(id: number): Reminder | undefined {
  return db
    .prepare(
      `SELECT id, user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id, sent, created_at FROM reminders WHERE id = ?`
    )
    .get(id) as unknown as Reminder | undefined;
}

/** Последнее напоминание пользователя (сработавшее или ближайшее) */
export function getLatestReminderForUser(userId: number): Reminder | undefined {
  return db
    .prepare(
      `SELECT id, user_id, text, remind_at, deliver_chat_id, created_by, source_chat_id, sent, created_at
       FROM reminders
       WHERE user_id = ?
       ORDER BY remind_at DESC
       LIMIT 1`
    )
    .get(userId) as unknown as Reminder | undefined;
}

function formatReminderWhen(iso: string, timezone: string): string {
  const date = new Date(iso);
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);

  if (diffSec > 0 && diffSec < 120) {
    return `через ${diffSec} сек (${date.toLocaleTimeString("ru-RU", { timeZone: timezone })})`;
  }

  return date.toLocaleString("ru-RU", { timeZone: timezone });
}

export function formatRemindersList(reminders: Reminder[], timezone: string): string {
  if (reminders.length === 0) {
    return "Напоминаний нет.";
  }

  return reminders
    .map((r) => {
      const when = formatReminderWhen(r.remind_at, timezone);
      const where = r.deliver_chat_id ? "💬 сюда" : "📩 лс";
      return `🔔 #${r.id} — ${when} (${where}): ${r.text}`;
    })
    .join("\n");
}

function getNowInTimezone(timezone: string): Date {
  const formatted = new Date().toLocaleString("en-US", { timeZone: timezone });
  return new Date(formatted);
}

function getZonedParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function compareZoned(
  a: { year: number; month: number; day: number; hour: number; minute: number },
  b: { year: number; month: number; day: number; hour: number; minute: number }
): number {
  return (
    a.year - b.year ||
    a.month - b.month ||
    a.day - b.day ||
    a.hour - b.hour ||
    a.minute - b.minute
  );
}

function zonedToUtc(
  timezone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  const target = { year, month, day, hour, minute };
  let low = Date.UTC(year, month - 1, day, hour - 12, minute);
  let high = Date.UTC(year, month - 1, day, hour + 12, minute);

  for (let i = 0; i < 48; i++) {
    const mid = Math.floor((low + high) / 2);
    const cmp = compareZoned(getZonedParts(new Date(mid), timezone), target);
    if (cmp === 0) return new Date(mid);
    if (cmp < 0) low = mid + 1;
    else high = mid - 1;
  }

  return new Date(Date.UTC(year, month - 1, day, hour, minute));
}

function buildDateInTimezone(
  timezone: string,
  parts: { hour: number; minute: number }
): Date {
  const localNow = getNowInTimezone(timezone);
  const target = zonedToUtc(
    timezone,
    localNow.getFullYear(),
    localNow.getMonth() + 1,
    localNow.getDate(),
    parts.hour,
    parts.minute
  );

  if (target <= new Date()) {
    const tomorrow = new Date(localNow);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return zonedToUtc(
      timezone,
      tomorrow.getFullYear(),
      tomorrow.getMonth() + 1,
      tomorrow.getDate(),
      parts.hour,
      parts.minute
    );
  }

  return target;
}

export function parseReminderInput(
  input: string,
  timezone: string
): { text: string; date: Date } | null {
  const trimmed = input.trim();

  const timeToday = trimmed.match(/^(\d{1,2}):(\d{2})\s+(.+)$/);
  if (timeToday) {
    const [, hours, minutes, text] = timeToday;
    const date = buildDateInTimezone(timezone, {
      hour: Number(hours),
      minute: Number(minutes),
    });
    return { text: text.trim(), date };
  }

  const fullDate = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})\s+(.+)$/);
  if (fullDate) {
    const [, day, month, year, hours, minutes, text] = fullDate;
    const date = zonedToUtc(
      timezone,
      Number(year),
      Number(month),
      Number(day),
      Number(hours),
      Number(minutes)
    );
    return { text: text.trim(), date };
  }

  const dayMonth = trimmed.match(/^(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})\s+(.+)$/);
  if (dayMonth) {
    const [, day, month, hours, minutes, text] = dayMonth;
    const localNow = getNowInTimezone(timezone);
    let year = localNow.getFullYear();
    let date = zonedToUtc(timezone, year, Number(month), Number(day), Number(hours), Number(minutes));
    if (date <= new Date()) {
      date = zonedToUtc(timezone, year + 1, Number(month), Number(day), Number(hours), Number(minutes));
    }
    return { text: text.trim(), date };
  }

  return null;
}

function normalizeReminderText(text: string): string {
  return text
    .replace(/(\d{1,2})[.:](\d{2})/g, "$1:$2")
    .replace(/(\d{1,2}:\d{2})([а-яёa-z])/gi, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

export function looksLikeListRemindersIntent(text: string): boolean {
  const lower = normalizeReminderText(text).toLowerCase();
  const patterns = [
    /мои\s+напоминан/i,
    /покажи\s+(?:мои\s+)?напоминан/i,
    /список\s+напоминан/i,
    /какие\s+(?:у\s+меня\s+)?напоминан/i,
    /что\s+(?:у\s+меня\s+)?напоминан/i,
    /выведи\s+напоминан/i,
    /^напоминания$/i,
    /^мои\s+напоминания$/i,
  ];
  return patterns.some((pattern) => pattern.test(lower));
}

export function looksLikeReminderIntent(text: string): boolean {
  if (looksLikeListRemindersIntent(text)) return false;
  return /напомни|(?:создай|сделай|поставь|добавь)\s+напоминан|remind/i.test(text);
}

export function buildRemindersReply(userId: number, timezone: string): string {
  const list = getUpcomingReminders(userId);
  return `🔔 Твои напоминания:\n\n${formatRemindersList(list, timezone)}`;
}

function buildTomorrowInTimezone(
  timezone: string,
  hour: number,
  minute: number
): Date {
  const localNow = getNowInTimezone(timezone);
  const tomorrow = new Date(localNow);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return zonedToUtc(
    timezone,
    tomorrow.getFullYear(),
    tomorrow.getMonth() + 1,
    tomorrow.getDate(),
    hour,
    minute
  );
}

function buildTodayInTimezone(
  timezone: string,
  hour: number,
  minute: number
): Date {
  const localNow = getNowInTimezone(timezone);
  const target = zonedToUtc(
    timezone,
    localNow.getFullYear(),
    localNow.getMonth() + 1,
    localNow.getDate(),
    hour,
    minute
  );
  if (target <= new Date()) {
    return buildTomorrowInTimezone(timezone, hour, minute);
  }
  return target;
}

export function tryParseReminderFromText(
  text: string,
  timezone: string
): { text: string; date: Date } | null {
  const trimmed = normalizeReminderText(text);

  const patterns: Array<{
    regex: RegExp;
    resolve: (m: RegExpMatchArray) => { text: string; date: Date };
  }> = [
    {
      regex: /напомни(?:\s+мне)?\s+через\s+(\d+)\s*(?:сек(?:унд(?:ы)?)?|с)\s*(.*)$/i,
      resolve: (m) => ({
        text: m[2].trim() || "напоминание",
        date: new Date(Date.now() + Number(m[1]) * 1000),
      }),
    },
    {
      regex: /через\s+(\d+)\s*(?:сек(?:унд(?:ы)?)?|с)\s+напомни(?:\s+мне)?\s*(.*)$/i,
      resolve: (m) => ({
        text: m[2].trim() || "напоминание",
        date: new Date(Date.now() + Number(m[1]) * 1000),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?\s+(.+?)\s+через\s+(\d+)\s*(?:сек(?:унд(?:ы)?)?|с)\s*$/i,
      resolve: (m) => ({
        text: m[1].trim(),
        date: new Date(Date.now() + Number(m[2]) * 1000),
      }),
    },
    {
      regex: /(?:сделай|создай|поставь|добавь)\s+напоминание\s+через\s+(\d+)\s*(?:сек(?:унд(?:ы)?)?|с)\s*(.*)$/i,
      resolve: (m) => ({
        text: m[2].trim() || "напоминание",
        date: new Date(Date.now() + Number(m[1]) * 1000),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?\s+через\s+(\d+)\s*(?:мин(?:ут)?|м)\s+(.+)/i,
      resolve: (m) => ({
        text: m[2].trim(),
        date: new Date(Date.now() + Number(m[1]) * 60 * 1000),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?\s+через\s+(\d+)\s*(?:час(?:а|ов)?|ч)\s+(.+)/i,
      resolve: (m) => ({
        text: m[2].trim(),
        date: new Date(Date.now() + Number(m[1]) * 60 * 60 * 1000),
      }),
    },
    {
      regex:
        /(?:сделай|создай|поставь|добавь)\s+напоминание\s+завтра\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)/i,
      resolve: (m) => ({
        text: m[3].trim(),
        date: buildTomorrowInTimezone(timezone, Number(m[1]), Number(m[2])),
      }),
    },
    {
      regex: /напоминание\s+завтра\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)/i,
      resolve: (m) => ({
        text: m[3].trim(),
        date: buildTomorrowInTimezone(timezone, Number(m[1]), Number(m[2])),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?\s+завтра\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s*(.*)$/i,
      resolve: (m) => ({
        text: m[3].trim() || "напоминание",
        date: buildTomorrowInTimezone(timezone, Number(m[1]), Number(m[2])),
      }),
    },
    {
      regex: /завтра\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s*(.*)$/i,
      resolve: (m) => ({
        text: m[3].trim() || "напоминание",
        date: buildTomorrowInTimezone(timezone, Number(m[1]), Number(m[2])),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?\s+сегодня\s+в\s+(\d{1,2}):(\d{2})\s+(.+)/i,
      resolve: (m) => ({
        text: m[3].trim(),
        date: buildTodayInTimezone(timezone, Number(m[1]), Number(m[2])),
      }),
    },
    {
      regex: /напомни(?:\s+мне)?(?:\s+в|\s+на)?\s*(\d{1,2}):(\d{2})\s+(.+)/i,
      resolve: (m) =>
        parseReminderInput(`${m[1]}:${m[2]} ${m[3]}`, timezone) ?? {
          text: m[3].trim(),
          date: buildTodayInTimezone(timezone, Number(m[1]), Number(m[2])),
        },
    },
    {
      regex:
        /(?:сделай|создай|поставь|добавь)\s+напоминание(?:\s+на|\s+в)?\s*(\d{1,2}):(\d{2})\s+(.+)/i,
      resolve: (m) =>
        parseReminderInput(`${m[1]}:${m[2]} ${m[3]}`, timezone) ?? {
          text: m[3].trim(),
          date: buildTodayInTimezone(timezone, Number(m[1]), Number(m[2])),
        },
    },
  ];

  for (const { regex, resolve } of patterns) {
    const match = trimmed.match(regex);
    if (match) {
      const result = resolve(match);
      if (result.text) return result;
    }
  }

  const slashDate = trimmed.match(/(\d{1,2}\.\d{1,2}(?:\.\d{4})?\s+\d{1,2}:\d{2}\s+.+)/);
  if (slashDate) {
    return parseReminderInput(slashDate[1], timezone);
  }

  return null;
}