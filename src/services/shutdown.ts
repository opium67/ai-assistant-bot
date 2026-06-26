import type { Context } from "grammy";
import fs from "node:fs";
import path from "node:path";
import { BUILTIN_OWNER_ID } from "../data/builtin-knowledge.js";
import { config } from "../config.js";
import { getPerson } from "./people.js";
import { releaseLock } from "../lock.js";
import { cancelPcShutdown, schedulePcShutdown } from "./pc-shutdown.js";

const SLEEP_FILE = path.join(config.projectDir, "data", "bot.sleeping");

const SHUTDOWN_PATTERNS: RegExp[] = [
  /^я\s+домой[!.?]*$/i,
  /^мне\s+домой[!.?]*$/i,
  /^пора\s+домой[!.?]*$/i,
  /^пора\s+на\s+дом[!.?]*$/i,
  /^иди\s+домой[!.?]*$/i,
  /^можно\s+домой[!.?]*$/i,
  /^мне\s+пора\s+домой[!.?]*$/i,
  /^пора\s+спать[!.?]*$/i,
  /^иди\s+спать[!.?]*$/i,
  /^хватит\s+на\s+сегодня[!.?]*$/i,
  /^конец\s+(?:рабочего\s+)?дня[!.?]*$/i,
  /^заканчивай\s+работу[!.?]*$/i,
  /^закончим\s+на\s+сегодня[!.?]*$/i,
  /^выключайся[!.?]*$/i,
  /^выключись[!.?]*$/i,
  /^отключайся[!.?]*$/i,
  /^отключись[!.?]*$/i,
  /^остановись[!.?]*$/i,
  /^стоп\s*бот[!.?]*$/i,
  /^бот\s+стоп[!.?]*$/i,
  /^бот\s+выключись[!.?]*$/i,
  /^бот\s+отключись[!.?]*$/i,
  /^спокойной\s+ночи[!.?]*$/i,
  /^до\s+завтра[!.?]*$/i,
  /^увидимся\s+завтра[!.?]*$/i,
  /^shutdown[!.?]*$/i,
  /^stop\s*bot[!.?]*$/i,
  /^go\s+home[!.?]*$/i,
  /^time\s+to\s+go\s+home[!.?]*$/i,
  /^(?:ну\s+)?(?:всё|все)[,]?\s+пора\s+домой[!.?]*$/i,
  /^(?:ну\s+)?(?:всё|все)[,]?\s+я\s+пошёл[!.?]*$/i,
  /^(?:ну\s+)?(?:всё|все)[,]?\s+я\s+пошла[!.?]*$/i,
];

const WAKE_PATTERNS: RegExp[] = [
  /^просыпайся[!.?]*$/i,
  /^проснись[!.?]*$/i,
  /^включись[!.?]*$/i,
  /^включайся[!.?]*$/i,
  /^запускайся[!.?]*$/i,
  /^на\s+работу[!.?]*$/i,
  /^доброе\s+утро[!.?]*$/i,
  /^продолжай\s+работу[!.?]*$/i,
  /^wake\s+up[!.?]*$/i,
  /^start\s*bot[!.?]*$/i,
  /^бот\s+включись[!.?]*$/i,
  /^бот\s+просыпайся[!.?]*$/i,
  /^отмени\s+выключение(?:\s+пк)?[!.?]*$/i,
  /^отмена\s+выключения[!.?]*$/i,
  /^cancel\s+shutdown[!.?]*$/i,
];

type ShutdownCallback = (reason: string) => Promise<void>;

let shutdownCallback: ShutdownCallback | null = null;

export function registerShutdownCallback(cb: ShutdownCallback): void {
  shutdownCallback = cb;
}

export function canRequestShutdown(userId: number): boolean {
  if (userId === BUILTIN_OWNER_ID) return true;
  const person = getPerson(userId);
  const role = person?.role?.toLowerCase() ?? "";
  return role.includes("тех") || role.includes("админ");
}

export function looksLikeShutdownPhrase(text: string): boolean {
  const t = text.trim();
  return SHUTDOWN_PATTERNS.some((p) => p.test(t));
}

export function looksLikeWakePhrase(text: string): boolean {
  const t = text.trim();
  return WAKE_PATTERNS.some((p) => p.test(t));
}

export function isBotSleeping(): boolean {
  return fs.existsSync(SLEEP_FILE);
}

export function markBotSleeping(reason: string): void {
  const dataDir = path.dirname(SLEEP_FILE);
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(
    SLEEP_FILE,
    JSON.stringify({ reason, at: new Date().toISOString() }, null, 2)
  );
}

export function clearBotSleeping(): void {
  if (fs.existsSync(SLEEP_FILE)) fs.unlinkSync(SLEEP_FILE);
}

function senderName(ctx: Context): string {
  const person = ctx.from ? getPerson(ctx.from.id) : undefined;
  return person?.display_name ?? ctx.from?.first_name ?? "друг";
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function buildShutdownReply(ctx: Context, text: string): string {
  const name = senderName(ctx);
  const lower = text.toLowerCase();

  if (/домой|go\s+home|на\s+дом|пошёл|пошла/.test(lower)) {
    return pick([
      `🌙 Хорошо, ${name}! С доброй дорогой домой — береги себя. Я выключаюсь, до завтра!`,
      `🌙 Принято, ${name}. Удачного пути! Пусть дорога будет лёгкой. Отдыхаю до утра.`,
      `🌙 Пора домой — согласен. ${name}, хорошего вечера и спокойной дороги! До завтра.`,
      `🌙 Всё, ${name}, иди отдыхать. С добрым путём домой! Я на связи снова после win:start.`,
    ]);
  }

  if (/спокойной\s+ночи|спать|sleep|пора\s+спать/.test(lower)) {
    return pick([
      `🌙 Спокойной ночи, ${name}! Сладких снов — я выключаюсь.`,
      `🌙 Доброй ночи, ${name}! Отдыхай хорошо, до завтра.`,
      `🌙 Принято, ${name}. Пусть ночь будет тихой — я ухожу спать.`,
    ]);
  }

  if (/до\s+завтра|увидимся|хватит|конец|заканчив/.test(lower)) {
    return pick([
      `🌙 Отлично поработали, ${name}! До завтра — хорошего отдыха.`,
      `🌙 Всё на сегодня, ${name}. Отдыхай с удовольствием, до завтра!`,
      `🌙 Принято, ${name}. Хорошего вечера! Увидимся завтра — я выключаюсь.`,
    ]);
  }

  return pick([
    `🌙 Ладно, ${name}! Хорошего вечера и спокойной дороги, если едешь домой. До завтра!`,
    `🌙 Выключаюсь, ${name}. Береги себя — буду ждать после win:start.`,
    `🌙 Всё, ${name}, отдыхай. С доброй дорогой и до завтра!`,
  ]);
}

export async function tryHandleShutdown(ctx: Context, text: string): Promise<boolean> {
  if (!ctx.from || !canRequestShutdown(ctx.from.id)) return false;

  if (looksLikeWakePhrase(text)) {
    const cancelled = cancelPcShutdown();
    if (/отмен|cancel/i.test(text.trim())) {
      await ctx.reply(
        cancelled
          ? "✅ Выключение ПК отменено."
          : "ℹ️ Активного выключения ПК не было (или уже поздно)."
      );
      return true;
    }

    if (!isBotSleeping()) {
      await ctx.reply("☀️ Я уже на связи. Watchdog активен.");
      return true;
    }
    clearBotSleeping();
    await ctx.reply(
      "☀️ Проснулся. Флаг сна снят — watchdog снова может следить.\n" +
        "Если процесс был остановлен: npm run win:start"
    );
    return true;
  }

  if (!looksLikeShutdownPhrase(text)) return false;

  const reason = text.trim();
  markBotSleeping(reason);

  const pcScheduled = schedulePcShutdown();
  let reply = buildShutdownReply(ctx, reason);
  if (pcScheduled) {
    reply +=
      `\n\n🖥 ПК выключится через ${config.shutdownPcDelaySec} сек.\n` +
      `Отмена: «отмени выключение» или shutdown /a`;
  } else if (config.shutdownPcEnabled) {
    reply += "\n\n🖥 Бот выключается. ПК останется включённым.";
  }

  await ctx.reply(reply);
  releaseLock();

  if (shutdownCallback) {
    void shutdownCallback(reason);
  } else {
    process.exit(0);
  }

  return true;
}