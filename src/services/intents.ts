import type { Context } from "grammy";
import { config } from "../config.js";
import { CAPABILITIES_REPLY } from "../data/builtin-knowledge.js";
import * as tasks from "./tasks.js";
import * as reminders from "./reminders.js";
import * as learning from "./learning.js";
import {
  calculateExpression,
  formatCalculationReply,
  tryParseCalculation,
} from "./calculator.js";
import { formatPersonasList, getPersona, PERSONAS } from "./personas.js";
import { looksLikePraise, pickPraiseReply } from "./praise.js";
import { formatDateTimeReply, looksLikeDateTimeQuery } from "./datetime-info.js";
import { formatIkeaHelpReply, looksLikeIkeaPriceQuery } from "./ikea-help.js";
import { hasIkeaArticleOrUrl, looksLikeIkeaPlQuery } from "./ikea-pl-search.js";
import {
  looksLikePostToGroupOnly,
  postToGroupHelpReply,
} from "./reply-routing.js";
import { askGrokFallback } from "./grok-fallback.js";
import { handleCurrencyRatesOrConversion } from "./currency-converter.js";
import {
  tryParseAddTask,
  tryParseCompleteTask,
  tryParseCompleteTaskByText,
  tryParseDelegateTask,
  tryParseDeleteReminder,
  tryParseDeleteReminderByText,
  tryParseDeleteTask,
  tryParseDeleteTaskByText,
} from "./command-parse.js";
import {
  handleReminderDeleteWithConfirmation,
  handleTaskDeleteWithConfirmation,
} from "../handlers/voice-confirm.js";
import * as people from "./people.js";

export type ModeHint = "writer" | "business" | "teacher" | "promo" | null;

export function detectModeHint(text: string): ModeHint {
  const lower = text.toLowerCase();

  if (/копирайт|пост|заголовок|слоган|рекламн|лендинг|промо.?текст/i.test(lower)) {
    return "writer";
  }
  if (/кп|коммерческ|клиент|делов|письмо клиент|претензи|договор/i.test(lower)) {
    return "business";
  }
  if (/объясни|простыми словами|как работает|научи|разжуй|для чайников/i.test(lower)) {
    return "teacher";
  }
  if (/описани[ея]\s+товар|маркетплейс|акци[яи]|утп|выгод|карточк/i.test(lower)) {
    return "promo";
  }

  return null;
}

export function buildModeHintContext(hint: ModeHint): string {
  if (!hint) return "";
  const persona = getPersona(hint);
  if (!persona?.prompt) return "";
  return `\n\n[Авто-режим для этого сообщения: ${persona.name}]\n${persona.prompt}`;
}

function looksLikeListTasks(text: string): boolean {
  return /^(?:мои\s+)?задачи\??$/i.test(text.trim()) ||
    /^покажи\s+задачи/i.test(text.trim()) ||
    /^список\s+задач/i.test(text.trim()) ||
    /^открой\s+задачи/i.test(text.trim()) ||
    /^что\s+в\s+задачах/i.test(text.trim());
}

function looksLikeCapabilities(text: string): boolean {
  return /^(?:что\s+ты\s+)?умеешь\??$/i.test(text.trim()) ||
    /^что\s+можешь/i.test(text.trim()) ||
    /^твои\s+возможности/i.test(text.trim()) ||
    /^что\s+ты\s+умеешь\s+делать/i.test(text.trim()) ||
    /^покажи\s+возможности/i.test(text.trim());
}

function tryParseModeSwitch(text: string): string | null {
  const trimmed = text.trim();

  const direct = trimmed.match(/^режим\s+(\w+)/i);
  if (direct?.[1]) return direct[1].toLowerCase();

  const become = trimmed.match(
    /^(?:стань|включи|переключи(?:сь)?\s+на)\s+(копирайтер|учител[ья]?|бизнес|промо|помощник|default|writer|teacher|business|promo)/i
  );
  if (become?.[1]) {
    const map: Record<string, string> = {
      копирайтер: "writer",
      учитель: "teacher",
      учителя: "teacher",
      бизнес: "business",
      промо: "promo",
      помощник: "default",
    };
    const word = become[1].toLowerCase();
    return map[word] ?? word;
  }

  return null;
}

function looksLikeKnowledgeList(text: string): boolean {
  return /^что\s+ты\s+знаешь/i.test(text.trim()) ||
    /^база\s+знаний/i.test(text.trim()) ||
    /^что\s+выучил/i.test(text.trim());
}

export async function tryHandleIntent(ctx: Context, text: string): Promise<boolean> {
  const userId = ctx.from!.id;

  if (looksLikePraise(text)) {
    const name = ctx.from?.first_name ?? null;
    await ctx.reply(pickPraiseReply(name));
    return true;
  }

  if (looksLikeCapabilities(text)) {
    await ctx.reply(CAPABILITIES_REPLY);
    return true;
  }

  if (
    looksLikePostToGroupOnly(text) ||
    /^(?:как\s+)?(?:написать|отправить|сказать)\s+(?:что[\s-]?то\s+)?(?:в\s+)?(?:групп[уе]|чат)/i.test(
      text.trim()
    )
  ) {
    await ctx.reply(postToGroupHelpReply());
    return true;
  }

  if (looksLikeDateTimeQuery(text)) {
    await ctx.reply(formatDateTimeReply(config.timezone));
    return true;
  }

  if (looksLikeIkeaPlQuery(text) && !hasIkeaArticleOrUrl(text)) {
    return false;
  }

  if (looksLikeIkeaPriceQuery(text)) {
    await ctx.reply(formatIkeaHelpReply(text));
    return true;
  }

  const modeArg = tryParseModeSwitch(text);
  if (modeArg) {
    const persona = getPersona(modeArg);
    if (!persona) {
      const ids = PERSONAS.map((p) => p.id).join(", ");
      await ctx.reply(`Неизвестный режим. Доступны: ${ids}`);
      return true;
    }
    learning.setUserMode(userId, persona.id);
    await ctx.reply(`🎭 Режим: ${persona.name}\n${persona.description}`);
    return true;
  }

  if (looksLikeKnowledgeList(text)) {
    const items = learning.getKnowledge(userId, ctx.chat?.id);
    const mode = learning.getUserMode(userId);
    const persona = getPersona(mode);
    await ctx.reply(
      `🎭 Режим: ${persona?.name ?? mode}\n\n` +
        `📚 База знаний:\n${learning.formatKnowledgeList(items)}\n\n` +
        `Удалить: /forget 3`
    );
    return true;
  }

  const delegate = tryParseDelegateTask(ctx, text);
  if (delegate) {
    const name =
      delegate.person.display_name ??
      delegate.person.first_name ??
      people.formatPersonShort(delegate.person);
    const prefixed = `[${name}] ${delegate.taskText}`;
    const task = tasks.addTask(userId, prefixed);
    await ctx.reply(
      `✅ Задача #${task.id} для ${people.formatPersonShort(delegate.person)}:\n${delegate.taskText}`
    );
    return true;
  }

  const taskText = tryParseAddTask(text);
  if (taskText) {
    const task = tasks.addTask(userId, taskText);
    await ctx.reply(`✅ Задача #${task.id} добавлена: ${task.text}`);
    return true;
  }

  if (looksLikeListTasks(text)) {
    const list = tasks.getOpenTasks(userId);
    await ctx.reply(`📋 Твои задачи:\n\n${tasks.formatTasksList(list)}`);
    return true;
  }

  const taskId = tryParseCompleteTask(text);
  const completeTaskText = taskId ? null : tryParseCompleteTaskByText(text);
  if (taskId || completeTaskText) {
    await ctx.reply(
      tasks.formatTaskCompleteReply(
        tasks.completeTaskByTarget(userId, {
          id: taskId ?? undefined,
          query: completeTaskText ?? undefined,
        })
      )
    );
    return true;
  }

  const deleteTaskId = tryParseDeleteTask(text);
  const deleteTaskText = deleteTaskId ? null : tryParseDeleteTaskByText(text);
  if (deleteTaskId || deleteTaskText) {
    const deleteReply = await handleTaskDeleteWithConfirmation(ctx, userId, {
      id: deleteTaskId ?? undefined,
      query: deleteTaskText ?? undefined,
    });
    if (!deleteReply.startsWith("⚠️")) await ctx.reply(deleteReply);
    return true;
  }

  const deleteReminderId = tryParseDeleteReminder(text);
  const deleteReminderText = deleteReminderId ? null : tryParseDeleteReminderByText(text);
  if (deleteReminderId || deleteReminderText) {
    const deleteReply = await handleReminderDeleteWithConfirmation(ctx, userId, {
      id: deleteReminderId ?? undefined,
      query: deleteReminderText ?? undefined,
    });
    if (!deleteReply.startsWith("⚠️")) await ctx.reply(deleteReply);
    return true;
  }

  const currencyReply = await handleCurrencyRatesOrConversion(text);
  if (currencyReply) {
    await ctx.reply(currencyReply);
    return true;
  }

  const calcExpr = tryParseCalculation(text);
  if (calcExpr) {
    const calc = calculateExpression(calcExpr);
    if (calc.ok) {
      await ctx.reply(formatCalculationReply(calcExpr, calc.formatted));
    } else {
      await askGrokFallback(ctx, userId, text, "Не удалось вычислить выражение");
    }
    return true;
  }

  return false;
}

export function formatModesHint(): string {
  return formatPersonasList();
}