import type { Context } from "grammy";
import { ID_TOKEN_PATTERN, parseIdToken } from "../utils/parse-id-token.js";
import { config } from "../config.js";
import * as reminders from "./reminders.js";
import * as people from "./people.js";
import type { Person } from "./people.js";
import {
  resolveCurrencyToken,
  type CurrencyConversion,
} from "./currency-converter.js";
import type { TranslateTarget } from "./translator.js";

const REMINDER_WORD = "(?:напоминани[ея]?|на[оo]минани[ея]?|напомни)";

function extractIdFromPatterns(patterns: RegExp[], text: string): number | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const id = parseIdToken(match[1]);
      if (id) return id;
    }
  }
  return null;
}

function cleanEntityNameToken(raw: string): string | null {
  const name = raw
    .trim()
    .replace(/^["'«»]+|["'«»]+$/g, "")
    .replace(/[.,!?]+$/g, "")
    .trim();

  if (name.length < 2) return null;
  if (parseIdToken(name) !== null && !/\s/.test(name)) return null;
  return name;
}

export function splitVoiceSegments(text: string): string[] {
  const t = text.trim();
  if (!t) return [];

  const parts = t
    .split(/\s+(?:и|а\s+также|потом|ещё|еще|плюс)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  return parts.length > 0 ? parts : [t];
}

export function tryParseAddTask(text: string): string | null {
  const patterns = [
    /^(?:добав(?:ь|ить)|создай|поставь|запиши)\s+задач[уеи][:\s]+(.+?)(?:\s+и\s+.+)?$/i,
    /^новая\s+задача[:\s]+(.+)/i,
    /^задача[:\s]+(.+)/i,
    /^todo[:\s]+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const taskText = match[1].trim();
      if (taskText.length >= 2) return taskText;
    }
  }

  return null;
}

export function tryParseAddNote(text: string): string | null {
  const patterns = [
    /^(?:запиши|сохрани|добавь|создай)\s+заметк[уи][:\s]+(.+)/i,
    /^заметка[:\s]+(.+)/i,
    /^note[:\s]+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const noteText = match[1].trim();
      if (noteText.length >= 2) return noteText;
    }
  }

  return null;
}

export function tryParseVoiceReminder(
  text: string
): { text: string; when?: string } | null {
  const parsed = reminders.tryParseReminderFromText(text.trim(), config.timezone);
  if (!parsed) return null;
  return { text: parsed.text, when: "" };
}

export function tryParseDeleteTask(text: string): number | null {
  const id = ID_TOKEN_PATTERN;
  return extractIdFromPatterns(
    [
      new RegExp(`(?:удали|убери|сотри|удалить|убрать)\\s+(?:${id}\\s+)?задач[уеи]?`, "i"),
      new RegExp(`(?:удали|убери|сотри|удалить|убрать)\\s+задач[уеи]?\\s*(?:номер\\s*)?#?${id}`, "i"),
      new RegExp(`задач[уеи]?\\s*(?:номер\\s*)?#?${id}\\s+(?:удали|убери|сотри|не\\s+нужн)`, "i"),
      new RegExp(`del(?:ete)?\\s+task\\s*#?${id}`, "i"),
    ],
    text.trim()
  );
}

export function tryParseDeleteTaskByText(text: string): string | null {
  const patterns = [
    /(?:удали|убери|сотри|удалить|убрать)\s+задач[уеи]?\s+(?:про\s+|о\s+|на\s+)?(.+)/i,
    /(?:удали|убери|сотри|удалить|убрать)\s+задач[уеи]?\s+["'«](.+?)["'»]\s*$/i,
    /задач[уеи]?\s+(.+?)\s+(?:удали|убери|сотри|не\s+нужн)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const name = cleanEntityNameToken(match[1]);
      if (name) return name;
    }
  }

  return null;
}

export function tryParseDeleteReminder(text: string): number | null {
  const id = ID_TOKEN_PATTERN;
  return extractIdFromPatterns(
    [
      new RegExp(
        `(?:удали|убери|отмени|сотри|удалить|убрать|отменить)\\s+${REMINDER_WORD}\\s*(?:номер\\s*)?#?${id}`,
        "i"
      ),
      new RegExp(`${REMINDER_WORD}\\s*(?:номер\\s*)?#?${id}\\s+(?:удали|убери|отмени)`, "i"),
      new RegExp(`cancel\\s+reminder\\s*#?${id}`, "i"),
    ],
    text.trim()
  );
}

/** «удали напоминание оплатить коммуналку» → «оплатить коммуналку» */
export function tryParseDeleteReminderByText(text: string): string | null {
  const patterns = [
    new RegExp(
      `(?:удали|убери|отмени|сотри|удалить|убрать|отменить)\\s+${REMINDER_WORD}\\s+(?:про\\s+)?(.+)`,
      "i"
    ),
    new RegExp(
      `(?:удали|убери|отмени|сотри)\\s+${REMINDER_WORD}\\s+["'«](.+?)["'»]`,
      "i"
    ),
    new RegExp(`${REMINDER_WORD}\\s+(.+?)\\s+(?:удали|убери|отмени)`, "i"),
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const name = cleanEntityNameToken(match[1]);
      if (name) return name;
    }
  }

  return null;
}

export function tryParseCompleteTask(text: string): number | null {
  const id = ID_TOKEN_PATTERN;
  return extractIdFromPatterns(
    [
      new RegExp(`^готово\\s*#?${id}`, "i"),
      new RegExp(`(?:готово|выполн(?:и|ил|ена?)|сделал|закр(?:ой|ыть))\\s+задач[уеи]?\\s*(?:номер\\s*)?#?${id}`, "i"),
      new RegExp(`задач[уеи]?\\s*(?:номер\\s*)?#?${id}\\s+(?:готово|выполнен|сделан)`, "i"),
      new RegExp(`^done\\s*#?${id}`, "i"),
    ],
    text.trim()
  );
}

export function tryParseCompleteTaskByText(text: string): string | null {
  const patterns = [
    /(?:готово|выполн(?:и|ил|ена?)|сделал|закр(?:ой|ыть)|done)\s+задач[уеи]?\s+(?:про\s+|о\s+|на\s+)?(.+)/i,
    /(?:готово|выполн(?:и|ил|ена?)|сделал|закр(?:ой|ыть)|done)\s+задач[уеи]?\s+["'«](.+?)["'»]\s*$/i,
    /задач[уеи]?\s+(.+?)\s+(?:готово|выполнен(?:а)?|сделан(?:а)?)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const name = cleanEntityNameToken(match[1]);
      if (name) return name;
    }
  }

  return null;
}

export function tryParseDelegateTask(
  ctx: Context,
  text: string
): { person: Person; taskText: string } | null {
  const match = text.trim().match(
    /^(?:поставь|добавь|создай|запиши)\s+задач[уеи]\s+([^:]+):\s*(.+)$/i
  );
  if (!match?.[1] || !match?.[2]) return null;

  const hint = match[1].trim();
  const taskText = match[2].trim();
  if (taskText.length < 2) return null;

  const lower = hint.toLowerCase();
  if (!hint || lower === "меня" || lower === "себя" || lower === "me") return null;

  const person = people.findPersonByHint(ctx, hint);
  if (!person) return null;

  return { person, taskText };
}

export function tryParseDeleteNote(text: string): number | "last" | null {
  const t = text.trim();
  if (/(?:удали|убери|сотри|отмени)\s+последн(?:юю|яя)\s+заметк/i.test(t)) {
    return "last";
  }

  const id = ID_TOKEN_PATTERN;
  const num = extractIdFromPatterns(
    [
      new RegExp(`(?:удали|убери|сотри|отмени|удалить|убрать)\\s+заметк[уи]?\\s*(?:номер\\s*)?#?${id}`, "i"),
      new RegExp(`заметк[уи]?\\s*(?:номер\\s*)?#?${id}\\s+(?:удали|убери|сотри|отмени)`, "i"),
    ],
    t
  );
  return num;
}

export function tryParseDeleteNoteByText(text: string): string | null {
  const patterns = [
    /(?:удали|убери|сотри|отмени|удалить|убрать)\s+заметк[уи]?\s+(?:про\s+)?(.+)/i,
    /(?:удали|убери|сотри)\s+заметк[уи]?\s+["'«](.+?)["'»]/i,
    /заметк[уи]?\s+(.+?)\s+(?:удали|убери|сотри)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) {
      const name = cleanEntityNameToken(match[1]);
      if (name) return name;
    }
  }

  return null;
}

export function looksLikeDeleteOrDoneCommand(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!/(?:удали|убери|сотри|отмени|готово|выполн|сделал|закр(?:ой|ыть)|done)/i.test(t)) {
    return false;
  }
  return new RegExp(`задач|${REMINDER_WORD}|заметк`, "i").test(t);
}

export function looksLikeVoiceStructuredCommand(text: string): boolean {
  const t = text.trim();
  if (looksLikeDeleteOrDoneCommand(t)) return true;
  if (tryParseAddTask(t)) return true;
  if (tryParseAddNote(t)) return true;
  if (tryParseVoiceReminder(t)) return true;
  if (/^(?:готово|выполн)/i.test(t)) return true;
  if (tryParseCurrencyImplicit(t)) return true;
  if (extractTranslatePortion(t)?.translate) return true;
  return false;
}

const CURRENCY_AMOUNT = String.raw`\d+(?:[.,]\d+)?`;
const CURRENCY_TOKEN = String.raw`[a-zA-Zа-яА-ЯёЁłŁ$€]+`;

function parseCurrencyAmount(raw: string): number | null {
  const n = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** «сколько будет 29 долларов» → 29 USD в BYN (целевая валюта по умолчанию). */
export function tryParseCurrencyImplicit(text: string): CurrencyConversion | null {
  const t = text.trim();
  if (!t) return null;

  const patterns: Array<{ regex: RegExp; amount: number; from: number }> = [
    {
      regex: new RegExp(
        `(?:сколько\\s+(?:будет|стоит|это|сейчас)?|how\\s+much\\s+(?:is|are)|ile\\s+(?:jest|to|będzie)?)\\s*(${CURRENCY_AMOUNT})\\s+(${CURRENCY_TOKEN})`,
        "i"
      ),
      amount: 1,
      from: 2,
    },
    {
      regex: new RegExp(
        `(?:сколько\\s+(?:будет|стоит)|how\\s+much)\\s+(${CURRENCY_AMOUNT})\\s+(${CURRENCY_TOKEN})\\b`,
        "i"
      ),
      amount: 1,
      from: 2,
    },
    {
      regex: new RegExp(`^(${CURRENCY_AMOUNT})\\s+(${CURRENCY_TOKEN})\\s*$`, "i"),
      amount: 1,
      from: 2,
    },
  ];

  for (const { regex, amount: ai, from: fi } of patterns) {
    const match = t.match(regex);
    if (!match?.[ai] || !match[fi]) continue;

    const amount = parseCurrencyAmount(match[ai]);
    const from = resolveCurrencyToken(match[fi]);
    if (!amount || !from || from === "BYN") continue;

    return { amount, from, to: "BYN" };
  }

  return null;
}

const TRANSLATE_TARGET_PATTERNS: Array<{ tgt: TranslateTarget; pattern: RegExp }> = [
  {
    tgt: "en",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)\s+(?:на\s+)?(?:английск(?:ий|ого|ую|ом)|po\s+angielsku|to\s+english|in\s+english|english)\s*[:\-—]?\s*/i,
  },
  {
    tgt: "pl",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)\s+(?:на\s+)?(?:польск(?:ий|ого|ую|ом)|po\s+polsku|na\s+polski|polish)\s*[:\-—]?\s*/i,
  },
  {
    tgt: "ru",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)\s+(?:на\s+)?(?:русск(?:ий|ого|ую|ом)|po\s+rosyjsku|russian)\s*[:\-—]?\s*/i,
  },
];

const TRANSLATE_SPLIT = /\s+(?:и|а\s+также|потом|ещё|еще|плюс)\s+/i;

export interface TranslatePortionResult {
  translate?: { text: string; tgt: TranslateTarget };
  remainder: string;
}

/** Отделяет «переведи на английский: текст» от остальной фразы (например, курс валют). */
export function extractTranslatePortion(text: string): TranslatePortionResult {
  const t = text.trim();
  if (!t) return { remainder: "" };

  for (const { tgt, pattern } of TRANSLATE_TARGET_PATTERNS) {
    if (!pattern.test(t)) continue;

    const body = t.replace(pattern, "").trim();
    const splitIdx = body.search(TRANSLATE_SPLIT);
    const translateText =
      splitIdx >= 0 ? body.slice(0, splitIdx).trim() : body.trim();
    const remainder =
      splitIdx >= 0 ? body.slice(splitIdx).replace(TRANSLATE_SPLIT, "").trim() : "";

    if (translateText.length >= 1) {
      return { translate: { text: translateText, tgt }, remainder };
    }
  }

  return { remainder: t };
}