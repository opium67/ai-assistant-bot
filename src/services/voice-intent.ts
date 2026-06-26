import * as grok from "./grok.js";
import { parseIdToken } from "../utils/parse-id-token.js";
import {
  extractTranslatePortion,
  splitVoiceSegments,
  tryParseAddNote,
  tryParseAddTask,
  tryParseCompleteTask,
  tryParseCompleteTaskByText,
  tryParseCurrencyImplicit,
  tryParseDeleteNote,
  tryParseDeleteNoteByText,
  tryParseDeleteReminder,
  tryParseDeleteReminderByText,
  tryParseDeleteTask,
  tryParseDeleteTaskByText,
  tryParseVoiceReminder,
} from "./command-parse.js";
import { buildVoiceContext } from "./voice-context.js";

function buildVoiceIntentSystem(context: string): string {
  return `Ты — парсер голосовых команд для бизнес-ассистента Grandis Group (Беларусь, IKEA).
Проанализируй текст и верни JSON-массив действий. Одна фраза может содержать НЕСКОЛЬКО действий.

${context}

Типы действий:
- {"type":"task","text":"текст","due_date":"сегодня|завтра|null"}
- {"type":"task_done","id":3}
- {"type":"task_del","id":3} или {"type":"task_del","text":"купить молоко"}
- {"type":"list_tasks"}
- {"type":"reminder","text":"текст","when":"завтра в 10:00"}
- {"type":"reminder_del","id":2} или {"type":"reminder_del","text":"оплатить коммуналку"}
- {"type":"list_reminders"}
- {"type":"note","text":"текст заметки"}
- {"type":"note_del","id":5} или {"type":"note_del","text":"встреча"} или {"type":"note_del","id":"last"}
- {"type":"list_notes"}
- {"type":"search_ikea","query":"BILLY"}
- {"type":"translate","text":"текст для перевода","tgt":"ru|pl|en"}
- {"type":"convert","amount":100,"from_cur":"PLN","to_cur":"BYN"}
- {"type":"chat","text":"вопрос"} — погода, IKEA, обычные вопросы

Примеры:
- "удали напоминание оплатить коммуналку" → [{"type":"reminder_del","text":"оплатить коммуналку"}]
- "поставь задачу молоко и какая погода завтра" → [{"type":"task","text":"молоко"},{"type":"chat","text":"какая погода завтра"}]
- "переведи на английский привет и сколько будет 29 долларов" → [{"type":"translate","text":"привет","tgt":"en"},{"type":"convert","amount":29,"from_cur":"USD","to_cur":"BYN"}]
- "сколько будет 29 долларов" → [{"type":"convert","amount":29,"from_cur":"USD","to_cur":"BYN"}]
- "покажи мои задачи" → [{"type":"list_tasks"}]
- "что завтра по погоде" → [{"type":"chat","text":"что завтра по погоде"}]

Верни ТОЛЬКО валидный JSON-массив без markdown.`;
}

export type VoiceAction =
  | { type: "task"; text: string; due_date?: string | null }
  | { type: "task_delegate"; text: string; assignee: string; due_date?: string | null }
  | { type: "task_done"; id?: number; text?: string }
  | { type: "task_del"; id?: number; text?: string }
  | { type: "reminder"; text: string; when?: string }
  | { type: "reminder_del"; id?: number; text?: string }
  | { type: "note"; text: string }
  | { type: "note_del"; id?: number | "last"; text?: string }
  | { type: "search_ikea"; query: string }
  | { type: "list_tasks" }
  | { type: "list_reminders" }
  | { type: "list_notes" }
  | { type: "translate"; text: string; tgt?: string }
  | {
      type: "convert";
      amount: number;
      from_cur: string;
      to_cur: string;
    }
  | { type: "chat"; text: string };

function resolveId(raw: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const id = parseIdToken(raw[key] as string | number | null | undefined);
    if (id) return id;
  }
  return null;
}

function normalizeAction(raw: Record<string, unknown>, fallback: string): VoiceAction | null {
  const type = String(raw.type ?? raw.action ?? "").toLowerCase();

  switch (type) {
    case "task":
      if (typeof raw.text === "string" && raw.text.trim()) {
        return {
          type: "task",
          text: raw.text.trim(),
          due_date: typeof raw.due_date === "string" ? raw.due_date : null,
        };
      }
      return null;
    case "task_done":
    case "complete_task":
    case "done_task": {
      const id = resolveId(raw, "id", "task_id", "number");
      if (id) return { type: "task_done", id };

      const text =
        typeof raw.text === "string"
          ? raw.text.trim()
          : typeof raw.query === "string"
            ? raw.query.trim()
            : typeof raw.name === "string"
              ? raw.name.trim()
              : "";
      return text ? { type: "task_done", text } : null;
    }
    case "task_del":
    case "delete_task":
    case "del_task":
    case "task_delete": {
      const id = resolveId(raw, "id", "task_id", "number");
      if (id) return { type: "task_del", id };

      const text =
        typeof raw.text === "string"
          ? raw.text.trim()
          : typeof raw.query === "string"
            ? raw.query.trim()
            : typeof raw.name === "string"
              ? raw.name.trim()
              : "";
      return text ? { type: "task_del", text } : null;
    }
    case "reminder":
      if (typeof raw.text === "string" && raw.text.trim()) {
        return {
          type: "reminder",
          text: raw.text.trim(),
          when: typeof raw.when === "string" ? raw.when : undefined,
        };
      }
      return null;
    case "reminder_del":
    case "delete_reminder":
    case "cancel_reminder":
    case "reminder_delete": {
      const id = resolveId(raw, "id", "reminder_id", "number");
      if (id) return { type: "reminder_del", id };

      const text =
        typeof raw.text === "string"
          ? raw.text.trim()
          : typeof raw.query === "string"
            ? raw.query.trim()
            : "";
      return text ? { type: "reminder_del", text } : null;
    }
    case "note":
      if (typeof raw.text === "string" && raw.text.trim()) {
        return { type: "note", text: raw.text.trim() };
      }
      return null;
    case "note_del":
    case "delete_note":
    case "del_note":
    case "note_delete": {
      if (raw.id === "last" || raw.id === "последняя" || raw.id === "последнюю") {
        return { type: "note_del", id: "last" };
      }
      const id = resolveId(raw, "id", "note_id", "number");
      if (id) return { type: "note_del", id };

      const text = typeof raw.text === "string" ? raw.text.trim() : "";
      return text ? { type: "note_del", text } : null;
    }
    case "search_ikea":
      if (typeof raw.query === "string" && raw.query.trim()) {
        return { type: "search_ikea", query: raw.query.trim() };
      }
      return null;
    case "list_tasks":
    case "tasks_list":
    case "show_tasks":
      return { type: "list_tasks" };
    case "list_reminders":
    case "reminders_list":
    case "show_reminders":
      return { type: "list_reminders" };
    case "list_notes":
    case "notes_list":
    case "show_notes":
      return { type: "list_notes" };
    case "translate":
      if (typeof raw.text === "string" && raw.text.trim()) {
        return {
          type: "translate",
          text: raw.text.trim(),
          tgt: typeof raw.tgt === "string" ? raw.tgt : undefined,
        };
      }
      return null;
    case "convert":
      if (
        typeof raw.amount === "number" &&
        typeof raw.from_cur === "string" &&
        typeof raw.to_cur === "string"
      ) {
        return {
          type: "convert",
          amount: raw.amount,
          from_cur: raw.from_cur,
          to_cur: raw.to_cur,
        };
      }
      return null;
    case "chat":
      return {
        type: "chat",
        text: typeof raw.text === "string" && raw.text.trim() ? raw.text.trim() : fallback,
      };
    default:
      return null;
  }
}

function parseVoiceJson(raw: string, fallback: string): VoiceAction[] {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "");

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    const items = Array.isArray(parsed) ? parsed : parsed !== null && typeof parsed === "object" ? [parsed] : [];

    const actions = items
      .map((item) =>
        typeof item === "object" && item !== null
          ? normalizeAction(item as Record<string, unknown>, fallback)
          : null
      )
      .filter((a): a is VoiceAction => a !== null);

    return actions.length > 0 ? actions : [{ type: "chat", text: fallback }];
  } catch {
    return [{ type: "chat", text: fallback }];
  }
}

function tryParseListVoiceAction(text: string): VoiceAction | null {
  const t = text.trim().toLowerCase();
  if (
    /^(?:покажи|список|выведи|какие|мои|открой)\s+(?:мои\s+)?задач/i.test(t) ||
    /^(?:list|show)\s+tasks?$/i.test(t)
  ) {
    return { type: "list_tasks" };
  }
  if (
    /^(?:покажи|список|выведи|какие|мои)\s+напоминан/i.test(t) ||
    /^(?:list|show)\s+reminders?$/i.test(t)
  ) {
    return { type: "list_reminders" };
  }
  if (
    /^(?:покажи|список|выведи|какие|мои)\s+заметк/i.test(t) ||
    /^(?:list|show)\s+notes?$/i.test(t)
  ) {
    return { type: "list_notes" };
  }
  return null;
}

function appendLocalConvertAndTranslate(
  actions: VoiceAction[],
  text: string
): boolean {
  const split = extractTranslatePortion(text);
  let handled = false;

  if (split.translate) {
    actions.push({
      type: "translate",
      text: split.translate.text,
      tgt: split.translate.tgt,
    });
    handled = true;

    const currency = tryParseCurrencyImplicit(split.remainder);
    if (currency) {
      actions.push({
        type: "convert",
        amount: currency.amount,
        from_cur: currency.from,
        to_cur: currency.to,
      });
      return true;
    }
  }

  const currency = tryParseCurrencyImplicit(text);
  if (currency) {
    actions.push({
      type: "convert",
      amount: currency.amount,
      from_cur: currency.from,
      to_cur: currency.to,
    });
    return true;
  }

  return handled;
}

/** Локальный разбор одного сегмента голосовой фразы. */
export function tryLocalVoiceActions(text: string): VoiceAction[] | null {
  const actions: VoiceAction[] = [];
  const t = text.trim();

  const listAction = tryParseListVoiceAction(t);
  if (listAction) return [listAction];

  if (appendLocalConvertAndTranslate(actions, t)) {
    return actions;
  }

  const taskDel = tryParseDeleteTask(t);
  if (taskDel) {
    actions.push({ type: "task_del", id: taskDel });
  } else {
    const taskDelText = tryParseDeleteTaskByText(t);
    if (taskDelText) actions.push({ type: "task_del", text: taskDelText });
  }

  const taskDone = tryParseCompleteTask(t);
  if (taskDone) {
    actions.push({ type: "task_done", id: taskDone });
  } else {
    const taskDoneText = tryParseCompleteTaskByText(t);
    if (taskDoneText) actions.push({ type: "task_done", text: taskDoneText });
  }

  const reminderDel = tryParseDeleteReminder(t);
  if (reminderDel) {
    actions.push({ type: "reminder_del", id: reminderDel });
  } else {
    const reminderDelText = tryParseDeleteReminderByText(t);
    if (reminderDelText) actions.push({ type: "reminder_del", text: reminderDelText });
  }

  const noteDel = tryParseDeleteNote(t);
  if (noteDel === "last") {
    actions.push({ type: "note_del", id: "last" });
  } else if (noteDel) {
    actions.push({ type: "note_del", id: noteDel });
  } else {
    const noteDelText = tryParseDeleteNoteByText(t);
    if (noteDelText) actions.push({ type: "note_del", text: noteDelText });
  }

  const taskAdd = tryParseAddTask(t);
  if (taskAdd) actions.push({ type: "task", text: taskAdd });

  const noteAdd = tryParseAddNote(t);
  if (noteAdd) actions.push({ type: "note", text: noteAdd });

  const reminderAdd = tryParseVoiceReminder(t);
  if (reminderAdd) {
    actions.push({ type: "reminder", text: reminderAdd.text, when: reminderAdd.when });
  }

  return actions.length > 0 ? actions : null;
}

function isStructuredAction(action: VoiceAction): boolean {
  return action.type !== "chat";
}

async function parseSegmentWithGrok(
  userId: number,
  text: string
): Promise<VoiceAction[]> {
  const context = await buildVoiceContext(userId);
  const raw = await grok.chatSimple(userId, buildVoiceIntentSystem(context), text);
  const grokActions = parseVoiceJson(raw, text);

  const localAfter = tryLocalVoiceActions(text);
  if (localAfter && grokActions.every((a) => a.type === "chat")) {
    return localAfter;
  }

  const merged: VoiceAction[] = [];
  for (const action of grokActions) {
    if (action.type === "chat") {
      const fix = tryLocalVoiceActions(action.text);
      if (fix) {
        merged.push(...fix);
        continue;
      }
    }
    merged.push(action);
  }

  return merged.length > 0 ? merged : [{ type: "chat", text }];
}

/** Разбор голосовых команд: несколько действий, локально + Grok. */
export async function parseVoiceIntents(userId: number, text: string): Promise<VoiceAction[]> {
  const allActions: VoiceAction[] = [];
  const split = extractTranslatePortion(text);

  if (split.translate) {
    allActions.push({
      type: "translate",
      text: split.translate.text,
      tgt: split.translate.tgt,
    });

    const currency = tryParseCurrencyImplicit(split.remainder);
    if (currency) {
      allActions.push({
        type: "convert",
        amount: currency.amount,
        from_cur: currency.from,
        to_cur: currency.to,
      });
      return allActions;
    }

    if (split.remainder.trim()) {
      const remainderLocal = tryLocalVoiceActions(split.remainder);
      if (remainderLocal) {
        allActions.push(...remainderLocal);
        return allActions;
      }
    } else {
      return allActions;
    }
  }

  const segments = splitVoiceSegments(split.remainder.trim() || text);
  const needsGrok: string[] = [];

  for (const segment of segments) {
    const local = tryLocalVoiceActions(segment);
    if (local) {
      allActions.push(...local);
    } else {
      needsGrok.push(segment);
    }
  }

  if (needsGrok.length === 0) {
    return allActions.length > 0 ? allActions : [{ type: "chat", text }];
  }

  const grokInput = needsGrok.length === segments.length ? text : needsGrok.join(" и ");
  const grokActions = await parseSegmentWithGrok(userId, grokInput);

  for (const action of grokActions) {
    if (isStructuredAction(action)) {
      allActions.push(action);
    } else {
      allActions.push(action);
    }
  }

  if (allActions.length === 0) {
    return [{ type: "chat", text }];
  }

  return allActions;
}