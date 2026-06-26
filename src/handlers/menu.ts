import type { Bot, Context } from "grammy";
import { Keyboard } from "grammy";
import { config } from "../config.js";
import * as tasks from "../services/tasks.js";
import * as reminders from "../services/reminders.js";
import * as notes from "../services/notes.js";
import * as people from "../services/people.js";
import * as menuSessions from "../services/menu-sessions.js";
import * as pendingReminders from "../services/pending-reminders.js";
import { formatIkeaHelpReply } from "../services/ikea-help.js";
import { hasIkeaArticleOrUrl, looksLikeIkeaPlQuery } from "../services/ikea-pl-search.js";
import { handleSmartChat } from "../services/smart-assistant.js";
import * as memory from "../services/memory.js";

import { sanitizeAssistantReply } from "../utils/reply-format.js";
import { pickThinkingLabel } from "../utils/thinking.js";
import { looksLikeExplicitWebSearch } from "../services/web-search.js";
import {
  calculateExpression,
  formatCalculationReply,
  tryParseCalculation,
} from "../services/calculator.js";
import { buildMorningBriefing } from "../services/morning-briefing.js";
import { askGrokFallback } from "../services/grok-fallback.js";
import { sendTasksInlineList } from "./task-inline.js";
import {
  handleCurrencyConversionText,
  type CurrencyCode,
} from "../services/currency-converter.js";
import {
  buildCalcMathKeyboard,
  buildCurrencyAmountKeyboard,
  buildCurrencyPairsKeyboard,
  calcIntroText,
  CALC_AUX,
  decodePairSession,
  encodePairSession,
  fetchAllRatesReply,

  mathModeText,
  pairPromptText,
  parsePairButton,
  runPairConversion,
  tryParseQuickAmount,
} from "../services/currency-keyboard.js";
import * as grok from "../services/grok.js";
import {
  buildTranslatePrompt,
  formatTranslateReply,
  parseTranslateRequest,
} from "../services/translator.js";

export const MENU_TITLE = "🏠 Главное меню";

export const MENU_BUTTONS = {
  IKEA: "🔍 Поиск ИКЕА",
  DIGEST: "📊 Дайджест",
  TASKS: "📋 Задачи",
  REMINDERS: "⏰ Напоминания",
  NOTES: "📝 Заметки",
  CALC: "🪙 Калькулятор",
  TRANSLATE: "🌐 Переводчик",
  PEOPLE: "👥 Пользователи",
  BACK: "◀️ Меню",
  HIDE: "✖️ Скрыть",
  ADD_TASK: "➕ Добавить задачу",
  ADD_REMINDER: "➕ Новое напоминание",
  ADD_NOTE: "➕ Новая заметка",
  DEL_NOTE: "🗑 Удалить заметку",
  REFRESH_DIGEST: "🔄 Обновить",
} as const;

const ALL_MENU_LABELS = new Set<string>(Object.values(MENU_BUTTONS));

export function buildMainReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.IKEA)
    .text(MENU_BUTTONS.DIGEST)
    .row()
    .text(MENU_BUTTONS.TASKS)
    .text(MENU_BUTTONS.REMINDERS)
    .row()
    .text(MENU_BUTTONS.NOTES)
    .text(MENU_BUTTONS.CALC)
    .row()
    .text(MENU_BUTTONS.TRANSLATE)
    .text(MENU_BUTTONS.PEOPLE)
    .row()
    .text(MENU_BUTTONS.HIDE)
    .resized()
    .persistent();
}

function tasksReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.ADD_TASK)
    .row()
    .text(MENU_BUTTONS.BACK)
    .resized()
    .persistent();
}

function remindersReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.ADD_REMINDER)
    .row()
    .text(MENU_BUTTONS.BACK)
    .resized()
    .persistent();
}

function notesReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.ADD_NOTE)
    .text(MENU_BUTTONS.DEL_NOTE)
    .row()
    .text(MENU_BUTTONS.BACK)
    .resized()
    .persistent();
}

function sectionReplyKeyboard(): Keyboard {
  return new Keyboard().text(MENU_BUTTONS.BACK).resized().persistent();
}

function digestReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.REFRESH_DIGEST)
    .row()
    .text(MENU_BUTTONS.BACK)
    .resized()
    .persistent();
}

function replyOpts(keyboard: Keyboard) {
  return {
    reply_markup: keyboard,
    link_preview_options: { is_disabled: true as const },
  };
}

async function replyWithKeyboard(
  ctx: Context,
  text: string,
  keyboard: Keyboard = buildMainReplyKeyboard()
): Promise<void> {
  await ctx.reply(text, replyOpts(keyboard));
}

export async function showMainMenu(ctx: Context, greeting?: string): Promise<void> {
  const name = ctx.from?.first_name ?? "друг";
  const body =
    greeting ??
    `${MENU_TITLE}\n\nПривет, ${name}! Выбери раздел кнопкой ниже — или напиши запрос текстом.`;
  await replyWithKeyboard(ctx, body);
}

async function handleIkea(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  menuSessions.setSession(ctx.from.id, "ikea");
  await replyWithKeyboard(
    ctx,
    "🔍 Поиск ИКЕА\n\n" +
      "Пришли ссылку ikea.com/pl или артикул (123.456.78).\n" +
      "Помогу с текстом для клиента и подскажу, что передать менеджеру.",
    sectionReplyKeyboard()
  );
}

async function handleDigest(ctx: Context): Promise<void> {
  if (!ctx.from) return;

  const thinking = await ctx.reply("📊 Собираю дайджест...");
  const person = people.getPerson(ctx.from.id) ?? people.syncPersonFromContext(ctx);
  const briefing = await buildMorningBriefing(person, config.timezone);
  await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});

  await replyWithKeyboard(ctx, `📊 Дайджест\n\n${briefing}`, digestReplyKeyboard());
}

async function handleTasks(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  await replyWithKeyboard(
    ctx,
    "📋 Задачи — нажми на задачу ниже для ✅ или 🗑",
    tasksReplyKeyboard()
  );
  await sendTasksInlineList(ctx, ctx.from.id);
}

async function handleReminders(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  const body = reminders.buildRemindersReply(ctx.from.id, config.timezone);
  await replyWithKeyboard(
    ctx,
    `${body}\n\nПример: «напомни завтра в 10:00 звонок»`,
    remindersReplyKeyboard()
  );
}

async function handleNotes(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  const list = notes.listNotes(ctx.from.id);
  await replyWithKeyboard(
    ctx,
    `📝 Заметки\n\n${notes.formatNotesList(list)}`,
    notesReplyKeyboard()
  );
}

async function handleCalc(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  menuSessions.setSession(ctx.from.id, "calc", null);
  await replyWithKeyboard(
    ctx,
    calcIntroText(),
    buildCurrencyPairsKeyboard(MENU_BUTTONS.BACK)
  );
}

async function handleCalcPairSelect(
  ctx: Context,
  pair: { from: CurrencyCode; to: CurrencyCode }
): Promise<void> {
  if (!ctx.from) return;
  menuSessions.setSession(ctx.from.id, "calc", encodePairSession(pair.from, pair.to));
  await replyWithKeyboard(
    ctx,
    pairPromptText(pair.from, pair.to),
    buildCurrencyAmountKeyboard(pair, MENU_BUTTONS.BACK)
  );
}

async function handleCalcAmount(
  ctx: Context,
  pair: { from: CurrencyCode; to: CurrencyCode },
  amount: number
): Promise<void> {
  if (!ctx.from) return;
  const thinking = await ctx.reply("⏳ Считаю...");
  const text = await runPairConversion(amount, pair.from, pair.to);
  await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
  await replyWithKeyboard(
    ctx,
    text,
    buildCurrencyAmountKeyboard(pair, MENU_BUTTONS.BACK)
  );
}

async function handleTranslate(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  menuSessions.setSession(ctx.from.id, "translate");
  await replyWithKeyboard(
    ctx,
    "🌐 Переводчик текста\n\n" +
      "Пришли фразу или абзац — переведу на нужный язык.\n" +
      "По умолчанию — на русский.\n\n" +
      "Примеры:\n" +
      "• Dzień dobry, jak się masz?\n" +
      "• на английский: Привет, как дела?\n" +
      "• na polski: Good morning\n" +
      "• переведи на польский: Сколько стоит доставка?",
    sectionReplyKeyboard()
  );
}

async function handlePeople(ctx: Context): Promise<void> {
  const list = people.listPeople();
  const body =
    list.length === 0
      ? "👥 Пока никого не знаю.\n\nНапиши боту в группе или обучи: /learn person @user ..."
      : `👥 Пользователи\n\n${people.formatPeopleList(list)}`;

  await replyWithKeyboard(ctx, body, buildMainReplyKeyboard());
}

async function handleNoteDeletePrompt(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  const list = notes.listNotes(ctx.from.id);
  if (list.length === 0) {
    await replyWithKeyboard(ctx, "📝 Заметок для удаления нет.", notesReplyKeyboard());
    return;
  }

  menuSessions.setSession(ctx.from.id, "note_del");
  await replyWithKeyboard(
    ctx,
    "🗑 Удалить заметку\n\nНапиши номер заметки (например: 3)\n\n" +
      notes.formatNotesList(list),
    sectionReplyKeyboard()
  );
}

function isBackToMenu(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed === MENU_BUTTONS.BACK ||
    /^(?:меню|отмена|назад)$/i.test(trimmed)
  );
}

function isHideKeyboard(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed === MENU_BUTTONS.HIDE ||
    /^(?:скрыть|закрыть(?:\s+меню)?|убрать(?:\s+кнопки)?)$/i.test(trimmed)
  );
}

const QUESTION_LEAD =
  /^(?:кто|что|где|когда|куда|откуда|почему|зачем|какой|какая|какие|каково|как|чей|чья|чьё|сколько\s+(?:стоит|будет|сейчас|сегодня)|можно\s+ли|есть\s+ли|tell\s+me|what(?:'s|s| is| are)?|who(?:'s|s| is| are)?|where|when|why|how)\b/i;

function looksLikeGeneralQuestion(text: string): boolean {
  const t = text.trim();
  if (t.length < 10) return false;
  if (/\?\s*$/.test(t)) return true;
  return QUESTION_LEAD.test(t);
}

function looksLikeMathInput(text: string): boolean {
  if (tryParseCalculation(text)) return true;
  const t = text.trim();
  if (/^[\d\s.,+\-*/%()]+$/.test(t) && /[\d]/.test(t)) return true;
  return /^(?:посчитай|вычисли|сколько\s+будет|calc)\b/i.test(t);
}

async function exitSessionToSmartChat(
  ctx: Context,
  userId: number,
  trimmed: string,
  options: { forceWeb?: boolean; thinkingLabel?: string } = {}
): Promise<void> {
  menuSessions.clearSession(userId);
  const thinking = await ctx.reply(
    options.thinkingLabel ?? pickThinkingLabel(trimmed)
  );
  const result = await handleSmartChat(ctx, userId, trimmed, {
    thinkingId: thinking.message_id,
    forceWeb: options.forceWeb ?? looksLikeExplicitWebSearch(trimmed),
    knowledgeScope: "user",
  });
  memory.saveMessage(userId, "user", trimmed);
  memory.saveMessage(userId, "assistant", sanitizeAssistantReply(result.reply));
}

async function hideReplyKeyboard(ctx: Context): Promise<void> {
  menuSessions.clearSession(ctx.from!.id);
  await ctx.reply("Клавиатура скрыта. /menu — открыть меню снова.", {
    reply_markup: { remove_keyboard: true },
    link_preview_options: { is_disabled: true },
  });
}

export function isMenuButtonLabel(text: string): boolean {
  return ALL_MENU_LABELS.has(text.trim());
}

export async function tryHandleMenuButton(ctx: Context, text: string): Promise<boolean> {
  if (!ctx.from || ctx.chat?.type !== "private") return false;

  const trimmed = text.trim();

  if (isHideKeyboard(trimmed)) {
    await hideReplyKeyboard(ctx);
    return true;
  }

  if (isBackToMenu(trimmed)) {
    menuSessions.clearSession(ctx.from.id);
    await showMainMenu(ctx, MENU_TITLE);
    return true;
  }

  if (/^калькулятор$/i.test(trimmed)) {
    await handleCalc(ctx);
    return true;
  }

  switch (trimmed) {
    case MENU_BUTTONS.IKEA:
      await handleIkea(ctx);
      return true;
    case MENU_BUTTONS.DIGEST:
    case MENU_BUTTONS.REFRESH_DIGEST:
      await handleDigest(ctx);
      return true;
    case MENU_BUTTONS.TASKS:
      menuSessions.clearSession(ctx.from.id);
      await handleTasks(ctx);
      return true;
    case MENU_BUTTONS.REMINDERS:
      menuSessions.clearSession(ctx.from.id);
      await handleReminders(ctx);
      return true;
    case MENU_BUTTONS.NOTES:
      menuSessions.clearSession(ctx.from.id);
      await handleNotes(ctx);
      return true;
    case MENU_BUTTONS.CALC:
      await handleCalc(ctx);
      return true;
    case MENU_BUTTONS.TRANSLATE:
      await handleTranslate(ctx);
      return true;
    case MENU_BUTTONS.PEOPLE:
      menuSessions.clearSession(ctx.from.id);
      await handlePeople(ctx);
      return true;
    case MENU_BUTTONS.ADD_NOTE:
      menuSessions.setSession(ctx.from.id, "note_add");
      await replyWithKeyboard(
        ctx,
        "📝 Новая заметка\n\nНапиши текст заметки одним сообщением.",
        sectionReplyKeyboard()
      );
      return true;
    case MENU_BUTTONS.DEL_NOTE:
      await handleNoteDeletePrompt(ctx);
      return true;
    case MENU_BUTTONS.ADD_TASK:
      menuSessions.setSession(ctx.from.id, "task_add");
      await replyWithKeyboard(
        ctx,
        "📋 Новая задача\n\nНапиши текст задачи.",
        sectionReplyKeyboard()
      );
      return true;
    case MENU_BUTTONS.ADD_REMINDER:
      menuSessions.setSession(ctx.from.id, "remind_add");
      await replyWithKeyboard(
        ctx,
        "⏰ Новое напоминание\n\n" +
          "Напиши время и текст, например:\n" +
          "• завтра в 10:00 звонок\n" +
          "• через 2 часа проверить почту",
        sectionReplyKeyboard()
      );
      return true;
    default:
      return false;
  }
}

export async function tryHandleMenuSession(ctx: Context, text: string): Promise<boolean> {
  if (!ctx.from || ctx.chat?.type !== "private") return false;

  const session = menuSessions.getSession(ctx.from.id);
  if (!session) return false;

  const trimmed = text.trim();
  if (isHideKeyboard(trimmed)) {
    await hideReplyKeyboard(ctx);
    return true;
  }

  if (isBackToMenu(trimmed)) {
    menuSessions.clearSession(ctx.from.id);
    await showMainMenu(ctx, MENU_TITLE);
    return true;
  }

  switch (session.mode) {
    case "ikea": {
      if (hasIkeaArticleOrUrl(trimmed) && !looksLikeIkeaPlQuery(trimmed)) {
        await replyWithKeyboard(ctx, formatIkeaHelpReply(trimmed), sectionReplyKeyboard());
        return true;
      }
      await exitSessionToSmartChat(ctx, ctx.from.id, trimmed, {
        forceWeb: true,
        thinkingLabel: "🔍 Анализирую IKEA Poland...",
      });
      return true;
    }

    case "calc": {
      if (trimmed === CALC_AUX.RATES) {
        const thinking = await ctx.reply("⏳ Загружаю курсы...");
        const ratesText = await fetchAllRatesReply();
        await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
        const pair = decodePairSession(session.extra);
        await replyWithKeyboard(
          ctx,
          ratesText,
          pair
            ? buildCurrencyAmountKeyboard(pair, MENU_BUTTONS.BACK)
            : buildCurrencyPairsKeyboard(MENU_BUTTONS.BACK)
        );
        return true;
      }

      if (trimmed === CALC_AUX.PAIRS) {
        menuSessions.setSession(ctx.from.id, "calc", null);
        await replyWithKeyboard(
          ctx,
          calcIntroText(),
          buildCurrencyPairsKeyboard(MENU_BUTTONS.BACK)
        );
        return true;
      }

      if (trimmed === CALC_AUX.MATH) {
        menuSessions.setSession(ctx.from.id, "calc", "math");
        await replyWithKeyboard(
          ctx,
          mathModeText(),
          buildCalcMathKeyboard(MENU_BUTTONS.BACK)
        );
        return true;
      }

      const pairButton = parsePairButton(trimmed);
      if (pairButton) {
        await handleCalcPairSelect(ctx, pairButton);
        return true;
      }

      const activePair = decodePairSession(session.extra);
      if (activePair) {
        const amount = tryParseQuickAmount(trimmed);
        if (amount) {
          await handleCalcAmount(ctx, activePair, amount);
          return true;
        }
      }

      const currency = await handleCurrencyConversionText(trimmed);
      if (currency) {
        await replyWithKeyboard(
          ctx,
          currency.ok ? currency.text : currency.error,
          activePair
            ? buildCurrencyAmountKeyboard(activePair, MENU_BUTTONS.BACK)
            : buildCurrencyPairsKeyboard(MENU_BUTTONS.BACK)
        );
        return true;
      }

      if (looksLikeMathInput(trimmed)) {
        const expr = tryParseCalculation(trimmed) ?? trimmed;
        const result = calculateExpression(expr);
        if (!result.ok) {
          await replyWithKeyboard(
            ctx,
            "Не понял выражение. Пример: 1200 * 1.2\n\n💱 Сменить пару — к валютам.",
            buildCalcMathKeyboard(MENU_BUTTONS.BACK)
          );
          return true;
        }
        await replyWithKeyboard(
          ctx,
          formatCalculationReply(expr, result.formatted),
          buildCalcMathKeyboard(MENU_BUTTONS.BACK)
        );
        return true;
      }

      await exitSessionToSmartChat(ctx, ctx.from.id, trimmed);
      return true;
    }

    case "translate": {
      if (trimmed.length < 1) {
        await replyWithKeyboard(
          ctx,
          "Пришли текст для перевода или нажми «◀️ Меню».",
          sectionReplyKeyboard()
        );
        return true;
      }

      if (looksLikeGeneralQuestion(trimmed)) {
        await exitSessionToSmartChat(ctx, ctx.from.id, trimmed);
        return true;
      }

      const request = parseTranslateRequest(trimmed);
      const thinking = await ctx.reply("🌐 Перевожу...");

      try {
        const translation = await grok.chat(
          ctx.from.id,
          buildTranslatePrompt(request),
          memory.getChatHistory(ctx.from.id),
          ""
        );
        await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
        await replyWithKeyboard(
          ctx,
          formatTranslateReply(request, translation),
          sectionReplyKeyboard()
        );
        memory.saveMessage(ctx.from.id, "user", trimmed);
        memory.saveMessage(ctx.from.id, "assistant", translation.trim());
      } catch {
        await ctx.api.deleteMessage(ctx.chat!.id, thinking.message_id).catch(() => {});
        await askGrokFallback(ctx, ctx.from.id, buildTranslatePrompt(request), "Ошибка перевода");
      }
      return true;
    }

    case "note_add": {
      if (trimmed.length < 1) {
        await replyWithKeyboard(
          ctx,
          "Заметка пустая. Напиши текст или нажми «◀️ Меню».",
          sectionReplyKeyboard()
        );
        return true;
      }
      if (looksLikeGeneralQuestion(trimmed)) {
        await exitSessionToSmartChat(ctx, ctx.from.id, trimmed);
        return true;
      }
      const note = notes.addNote(ctx.from.id, trimmed);
      menuSessions.clearSession(ctx.from.id);
      const list = notes.listNotes(ctx.from.id);
      await replyWithKeyboard(
        ctx,
        `✅ Заметка #${note.id} сохранена.\n\n📝 Заметки\n\n${notes.formatNotesList(list)}`,
        notesReplyKeyboard()
      );
      return true;
    }

    case "note_del": {
      const match = trimmed.match(/^#?(\d+)$/);
      if (!match) {
        if (looksLikeGeneralQuestion(trimmed)) {
          await exitSessionToSmartChat(ctx, ctx.from.id, trimmed);
          return true;
        }
        await replyWithKeyboard(
          ctx,
          "Напиши только номер заметки, например: 3",
          sectionReplyKeyboard()
        );
        return true;
      }
      const noteId = Number(match[1]);
      const ok = notes.deleteNote(ctx.from.id, noteId);
      menuSessions.clearSession(ctx.from.id);
      const list = notes.listNotes(ctx.from.id);
      await replyWithKeyboard(
        ctx,
        ok
          ? `🗑 Заметка #${noteId} удалена.\n\n📝 Заметки\n\n${notes.formatNotesList(list)}`
          : `Заметка #${noteId} не найдена.\n\n📝 Заметки\n\n${notes.formatNotesList(list)}`,
        notesReplyKeyboard()
      );
      return true;
    }

    case "task_add": {
      if (trimmed.length < 2) {
        await replyWithKeyboard(ctx, "Текст задачи слишком короткий.", sectionReplyKeyboard());
        return true;
      }
      if (looksLikeGeneralQuestion(trimmed)) {
        await exitSessionToSmartChat(ctx, ctx.from.id, trimmed);
        return true;
      }
      const task = tasks.addTask(ctx.from.id, trimmed);
      menuSessions.clearSession(ctx.from.id);
      const list = tasks.getOpenTasks(ctx.from.id);
      await replyWithKeyboard(
        ctx,
        `✅ Задача #${task.id} добавлена.\n\n📋 Твои задачи:\n\n${tasks.formatTasksList(list)}`,
        tasksReplyKeyboard()
      );
      return true;
    }

    case "remind_add": {
      const parsed = reminders.tryParseReminderFromText(trimmed, config.timezone);
      if (!parsed) {
        menuSessions.clearSession(ctx.from.id);
        await askGrokFallback(
          ctx,
          ctx.from.id,
          trimmed,
          "Напоминание: время не распознано автоматически"
        );
        return true;
      }
      menuSessions.clearSession(ctx.from.id);
      await pendingReminders.startPendingReminder(ctx, parsed.text, parsed.date);
      return true;
    }

    default:
      menuSessions.clearSession(ctx.from.id);
      return false;
  }
}

export function registerMenu(bot: Bot<Context>): void {
  bot.command("menu", async (ctx) => {
    if (ctx.chat?.type !== "private") {
      await ctx.reply("Меню доступно в личке с ботом. Напиши мне в лс и нажми /menu");
      return;
    }
    menuSessions.clearSession(ctx.from!.id);
    await showMainMenu(ctx);
  });
}