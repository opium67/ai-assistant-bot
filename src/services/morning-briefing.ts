import type { Api } from "grammy";
import { db } from "../db/database.js";
import { config } from "../config.js";
import * as people from "./people.js";
import * as tasks from "./tasks.js";
import * as reminders from "./reminders.js";
import { fetchWeather, formatWeatherReply } from "./weather.js";
import { fetchNbrbRates, formatCurrencyReply } from "./currency.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS morning_briefing_log (
    user_id INTEGER NOT NULL,
    sent_date TEXT NOT NULL,
    PRIMARY KEY (user_id, sent_date)
  );
`);

const TIPS = [
  "Проверь задачи: «мои задачи» — и закрой выполненные «готово N».",
  "Повторяющееся напоминание: «каждый день в 9:00 выпить воду».",
  "Задачи коллеги: «задачи @username» или «задачи Саши».",
  "Команда: «пингани владельцев» — позовёт всех владельцев в группе.",
  "IKEA: пришли ссылку ikea.com/pl — помогу с текстом для клиента.",
  "Курс и погода — спрашивай без обучения, данные актуальные.",
  "Напоминание коллеге: «напомни @user завтра в 10:00 звонок».",
];

function todayKey(timezone: string): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: timezone });
}

function greetingName(person: people.Person): string {
  return person.display_name ?? person.first_name ?? person.username ?? "друг";
}

function getZonedHour(timezone: string): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(new Date())
  );
}

export function isMorningWindow(timezone: string = config.timezone): boolean {
  const hour = getZonedHour(timezone);
  return hour >= config.morningBriefingHourStart && hour < config.morningBriefingHourEnd;
}

export function isWeekday(timezone: string = config.timezone): boolean {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
  }).format(new Date());
  return day !== "Sat" && day !== "Sun";
}

export function wasBriefingSentToday(userId: number, timezone: string): boolean {
  const date = todayKey(timezone);
  const row = db
    .prepare(`SELECT 1 FROM morning_briefing_log WHERE user_id = ? AND sent_date = ?`)
    .get(userId, date);
  return Boolean(row);
}

function markBriefingSent(userId: number, timezone: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO morning_briefing_log (user_id, sent_date) VALUES (?, ?)`
  ).run(userId, todayKey(timezone));
}

function getTodayReminders(userId: number, timezone: string) {
  const today = todayKey(timezone);
  return reminders.getUpcomingReminders(userId).filter((r) => {
    const remindDate = new Date(r.remind_at).toLocaleDateString("en-CA", {
      timeZone: timezone,
    });
    return remindDate === today;
  });
}

function formatTodayReminders(userId: number, timezone: string): string {
  const list = getTodayReminders(userId, timezone);
  if (list.length === 0) return "🔔 На сегодня напоминаний нет.";
  return `🔔 Напоминания на сегодня:\n${reminders.formatRemindersList(list, timezone)}`;
}

function formatTodayTasks(userId: number): string {
  const list = tasks.getOpenTasks(userId);
  if (list.length === 0) return "📋 Открытых задач нет — чистый день.";
  return `📋 Задачи (${list.length}):\n${tasks.formatTasksList(list)}`;
}

async function fetchBriefingExtras(): Promise<string[]> {
  const extras: string[] = [];

  const [weather, rates] = await Promise.all([
    fetchWeather("Minsk").catch(() => null),
    fetchNbrbRates(["USD", "EUR", "PLN", "RUB"]).catch(() => [] as Awaited<ReturnType<typeof fetchNbrbRates>>),
  ]);

  if (weather) {
    const lines = formatWeatherReply(weather).split("\n").slice(0, 4);
    extras.push(lines.join("\n"));
  }

  if (rates.length > 0) {
    extras.push(formatCurrencyReply(rates));
  }

  return extras;
}

function pickTip(): string {
  const day = new Date().getDate();
  return TIPS[day % TIPS.length];
}

export async function buildMorningBriefing(
  person: people.Person,
  timezone: string
): Promise<string> {
  const name = greetingName(person);
  const lines = [`☀️ Доброе утро, ${name}!`, ""];

  const openTasks = tasks.getOpenTasks(person.telegram_id);
  const todayRem = getTodayReminders(person.telegram_id, timezone);

  if (openTasks.length === 0 && todayRem.length === 0) {
    lines.push("Сегодня в списках пусто — хороший день для новых дел.", "");
  }

  lines.push(formatTodayTasks(person.telegram_id), "", formatTodayReminders(person.telegram_id, timezone));

  const dueToday = tasks.formatDueTasksBlock(
    "📅 Дедлайны сегодня",
    tasks.getTasksDueToday(person.telegram_id, timezone)
  );
  const dueTomorrow = tasks.formatDueTasksBlock(
    "📅 Дедлайны завтра",
    tasks.getTasksDueTomorrow(person.telegram_id, timezone)
  );
  if (dueToday) lines.push("", dueToday);
  if (dueTomorrow) lines.push("", dueTomorrow);

  const extras = await fetchBriefingExtras();
  if (extras.length > 0) {
    lines.push("", ...extras);
  }

  lines.push("", `💡 ${pickTip()}`, "", "Хорошего дня! 🚀");
  return lines.join("\n");
}

export async function sendMorningBriefingToUser(
  api: Api,
  person: people.Person,
  timezone: string
): Promise<boolean> {
  if (wasBriefingSentToday(person.telegram_id, timezone)) return false;

  const text = await buildMorningBriefing(person, timezone);

  try {
    await api.sendMessage(person.telegram_id, text, {
      link_preview_options: { is_disabled: true },
    });
    markBriefingSent(person.telegram_id, timezone);
    console.log(`Morning briefing sent to ${person.telegram_id}`);
    return true;
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "error_code" in error &&
      (error as { error_code: number }).error_code;
    if (code === 403) {
      console.warn(`Morning briefing: user ${person.telegram_id} needs /start`);
    } else {
      console.error(`Morning briefing failed for ${person.telegram_id}:`, error);
    }
    return false;
  }
}

export async function runMorningBriefings(
  api: Api,
  options: { force?: boolean; onBoot?: boolean; cronBackup?: boolean } = {}
): Promise<number> {
  if (!config.morningBriefingEnabled) return 0;

  const timezone = config.timezone;

  if (!options.force) {
    if (!isWeekday(timezone)) return 0;
    if (options.onBoot && !isMorningWindow(timezone)) return 0;
    if (options.cronBackup && !isMorningWindow(timezone)) return 0;
    if (!options.onBoot && !options.cronBackup && !isMorningWindow(timezone)) return 0;
  }

  const recipients = people.listPeople(50);
  let sent = 0;

  for (const person of recipients) {
    if (!options.force && wasBriefingSentToday(person.telegram_id, timezone)) continue;
    const ok = await sendMorningBriefingToUser(api, person, timezone);
    if (ok) sent++;
    await new Promise((r) => setTimeout(r, 800));
  }

  if (sent > 0) {
    console.log(`Morning briefings: sent ${sent}/${recipients.length}`);
  }

  return sent;
}