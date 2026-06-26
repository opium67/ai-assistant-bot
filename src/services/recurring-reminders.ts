import { db } from "../db/database.js";
import { config } from "../config.js";

export type RecurrenceKind = "daily" | "weekdays" | "weekly" | "monthly";

export interface RecurringReminder {
  id: number;
  user_id: number;
  text: string;
  rule_kind: RecurrenceKind;
  hour: number;
  minute: number;
  weekday: number | null;
  month_day: number | null;
  deliver_chat_id: number | null;
  created_by: number | null;
  source_chat_id: number | null;
  enabled: number;
  last_fired_date: string | null;
  created_at: string;
}

const WEEKDAYS: Record<string, number> = {
  понедельник: 1,
  понедельника: 1,
  пн: 1,
  вторник: 2,
  вторника: 2,
  вт: 2,
  сред: 3,
  среда: 3,
  среды: 3,
  четверг: 4,
  четверга: 4,
  чт: 4,
  пятниц: 5,
  пятница: 5,
  пятницы: 5,
  пт: 5,
  суббот: 6,
  суббота: 6,
  субботы: 6,
  сб: 6,
  воскресень: 0,
  воскресенье: 0,
  воскресенья: 0,
  вс: 0,
};

function getZonedParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayShort = get("weekday");
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 0,
  };

  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: weekdayMap[weekdayShort] ?? 0,
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

export function looksLikeListRecurringIntent(text: string): boolean {
  return /повторяющ|повторяющиеся\s+напоминан|мои\s+повтор|регулярн(?:ые)?\s+напоминан/i.test(
    text.trim()
  );
}

export function tryParseDeleteRecurring(text: string): number | null {
  const patterns = [
    /^(?:удали|убери|отмени)\s+повторяющ(?:ееся|иеся)?\s+напоминани[ея]?\s*#?(\d+)/i,
    /^повтор(?:яющееся)?\s*#?(\d+)\s+(?:удали|убери|отмени)/i,
  ];
  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) return Number(match[1]);
  }
  return null;
}

export interface ParsedRecurring {
  text: string;
  rule_kind: RecurrenceKind;
  hour: number;
  minute: number;
  weekday: number | null;
  month_day: number | null;
}

export function tryParseRecurringFromText(text: string): ParsedRecurring | null {
  const trimmed = text.trim().replace(/(\d{1,2})[.:](\d{2})/g, "$1:$2");

  const daily = trimmed.match(
    /^(?:сделай\s+)?(?:каждый\s+день|ежедневно)(?:\s+напоминание)?\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)$/i
  );
  if (daily) {
    return {
      text: daily[3].trim(),
      rule_kind: "daily",
      hour: Number(daily[1]),
      minute: Number(daily[2]),
      weekday: null,
      month_day: null,
    };
  }

  const weekdays = trimmed.match(
    /^(?:сделай\s+)?(?:каждый\s+будний\s+день|по\s+будням|каждый\s+рабочий\s+день)(?:\s+напоминание)?\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)$/i
  );
  if (weekdays) {
    return {
      text: weekdays[3].trim(),
      rule_kind: "weekdays",
      hour: Number(weekdays[1]),
      minute: Number(weekdays[2]),
      weekday: null,
      month_day: null,
    };
  }

  const weekly = trimmed.match(
    /^(?:сделай\s+)?кажд(?:ый|ую)\s+([а-яё]+)(?:\s+напоминание)?\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)$/i
  );
  if (weekly) {
    const wdKey = Object.keys(WEEKDAYS).find((k) =>
      weekly[1].toLowerCase().startsWith(k)
    );
    const weekday = wdKey ? WEEKDAYS[wdKey] : null;
    if (weekday === null) return null;
    return {
      text: weekly[4].trim(),
      rule_kind: "weekly",
      hour: Number(weekly[2]),
      minute: Number(weekly[3]),
      weekday,
      month_day: null,
    };
  }

  const monthly = trimmed.match(
    /^(?:сделай\s+)?кажд(?:ое|ого)\s+(\d{1,2})\s+числ[ао]?(?:\s+напоминание)?\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s+(.+)$/i
  );
  if (monthly) {
    return {
      text: monthly[4].trim(),
      rule_kind: "monthly",
      hour: Number(monthly[2]),
      minute: Number(monthly[3]),
      weekday: null,
      month_day: Number(monthly[1]),
    };
  }

  return null;
}

export function looksLikeRecurringIntent(text: string): boolean {
  if (looksLikeListRecurringIntent(text)) return false;
  if (tryParseDeleteRecurring(text) !== null) return false;
  return tryParseRecurringFromText(text) !== null;
}

export function addRecurringReminder(
  userId: number,
  parsed: ParsedRecurring,
  deliverChatId: number | null = null,
  createdBy: number | null = null,
  sourceChatId: number | null = null
): RecurringReminder {
  const result = db
    .prepare(
      `INSERT INTO recurring_reminders
       (user_id, text, rule_kind, hour, minute, weekday, month_day, deliver_chat_id, created_by, source_chat_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      parsed.text,
      parsed.rule_kind,
      parsed.hour,
      parsed.minute,
      parsed.weekday,
      parsed.month_day,
      deliverChatId,
      createdBy,
      sourceChatId
    );

  return getById(Number(result.lastInsertRowid as number | bigint))!;
}

export function getRecurringForUser(userId: number): RecurringReminder[] {
  return db
    .prepare(
      `SELECT id, user_id, text, rule_kind, hour, minute, weekday, month_day,
              deliver_chat_id, created_by, source_chat_id, enabled, last_fired_date, created_at
       FROM recurring_reminders
       WHERE user_id = ? AND enabled = 1
       ORDER BY id ASC`
    )
    .all(userId) as unknown as RecurringReminder[];
}

export function deleteRecurringReminder(userId: number, id: number): boolean {
  const result = db
    .prepare(`UPDATE recurring_reminders SET enabled = 0 WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  return Number(result.changes) > 0;
}

function getById(id: number): RecurringReminder | undefined {
  return db
    .prepare(
      `SELECT id, user_id, text, rule_kind, hour, minute, weekday, month_day,
              deliver_chat_id, created_by, source_chat_id, enabled, last_fired_date, created_at
       FROM recurring_reminders WHERE id = ?`
    )
    .get(id) as RecurringReminder | undefined;
}

function weekdayLabel(wd: number): string {
  const labels = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  return labels[wd] ?? String(wd);
}

function ruleLabel(item: RecurringReminder): string {
  const time = `${String(item.hour).padStart(2, "0")}:${String(item.minute).padStart(2, "0")}`;
  if (item.rule_kind === "daily") return `каждый день в ${time}`;
  if (item.rule_kind === "weekdays") return `по будням в ${time}`;
  if (item.rule_kind === "weekly" && item.weekday !== null) {
    return `каждый ${weekdayLabel(item.weekday)} в ${time}`;
  }
  if (item.rule_kind === "monthly" && item.month_day !== null) {
    return `${item.month_day} числа в ${time}`;
  }
  return time;
}

export function formatRecurringList(items: RecurringReminder[]): string {
  if (items.length === 0) return "Повторяющихся напоминаний нет.";
  return items
    .map((r) => `🔁 #${r.id} — ${ruleLabel(r)}: ${r.text}`)
    .join("\n");
}

function shouldFireToday(item: RecurringReminder, now: Date, timezone: string): boolean {
  const parts = getZonedParts(now, timezone);
  if (item.last_fired_date === parts.dateKey) return false;

  if (item.rule_kind === "daily") return true;
  if (item.rule_kind === "weekdays") {
    return parts.weekday >= 1 && parts.weekday <= 5;
  }
  if (item.rule_kind === "weekly") return item.weekday === parts.weekday;
  if (item.rule_kind === "monthly") return item.month_day === parts.day;
  return false;
}

function isDueNow(item: RecurringReminder, now: Date, timezone: string): boolean {
  const parts = getZonedParts(now, timezone);
  return parts.hour === item.hour && parts.minute === item.minute;
}

export function markRecurringFired(id: number, dateKey: string): void {
  db.prepare(`UPDATE recurring_reminders SET last_fired_date = ? WHERE id = ?`).run(
    dateKey,
    id
  );
}

export function getDueRecurringReminders(now: Date, timezone: string): RecurringReminder[] {
  const all = db
    .prepare(
      `SELECT id, user_id, text, rule_kind, hour, minute, weekday, month_day,
              deliver_chat_id, created_by, source_chat_id, enabled, last_fired_date, created_at
       FROM recurring_reminders WHERE enabled = 1`
    )
    .all() as unknown as RecurringReminder[];

  return all.filter(
    (item) =>
      shouldFireToday(item, now, timezone) && isDueNow(item, now, timezone)
  );
}

export function buildRecurringReply(userId: number): string {
  const list = getRecurringForUser(userId);
  return `🔁 Повторяющиеся напоминания:\n\n${formatRecurringList(list)}`;
}