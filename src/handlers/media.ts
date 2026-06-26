import type { Bot, Context } from "grammy";

import * as tasks from "../services/tasks.js";
import * as notes from "../services/notes.js";
import * as reminders from "../services/reminders.js";
import * as pendingReminders from "../services/pending-reminders.js";
import * as memory from "../services/memory.js";
import { config } from "../config.js";
import { checkGroupMessage } from "../utils/group-trigger.js";
import { isGroqSttAvailable, transcribeVoice } from "../services/groq-stt.js";
import { parseVoiceIntents, type VoiceAction } from "../services/voice-intent.js";
import { logVoicePipeline } from "../services/voice-debug.js";
import { analyzeIkeaPhotoGrok } from "../services/grok-vision.js";
import {
  fetchIkeaPlSearch,
  formatIkeaLinkedReply,
} from "../services/ikea-pl-search.js";
import { convertCurrency } from "../services/currency-converter.js";
import type { CurrencyCode } from "../services/currency-converter.js";
import { handleSmartChat, sendLongMessage } from "../services/smart-assistant.js";
import { sanitizeAssistantReply } from "../utils/reply-format.js";
import { ThinkingProgress } from "../utils/thinking-progress.js";
import { parseTranslateRequest, buildTranslatePrompt, formatTranslateReply } from "../services/translator.js";
import * as grok from "../services/grok.js";
import {
  askVoiceClarification,
  handleNoteDeleteWithConfirmation,
  handleReminderDeleteWithConfirmation,
  handleTaskDeleteWithConfirmation,
} from "./voice-confirm.js";
import { tryParseDelegateTask } from "../services/command-parse.js";
import * as people from "../services/people.js";
import { looksLikeVoiceStructuredCommand } from "../services/command-parse.js";

async function downloadFile(bot: Bot["api"], fileId: string): Promise<Buffer> {
  const file = await bot.getFile(fileId);
  const url = `https://api.telegram.org/file/bot${config.telegramToken}/${file.file_path}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("Не удалось скачать файл");
  return Buffer.from(await resp.arrayBuffer());
}

function parseDueDateToken(raw: string | null | undefined): string | null {
  if (!raw || raw === "null") return null;
  const t = raw.trim().toLowerCase();
  const today = new Date();
  const fmt = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: config.timezone });

  if (t === "сегодня") return fmt(today);
  if (t === "завтра") {
    const d = new Date(today);
    d.setDate(d.getDate() + 1);
    return fmt(d);
  }
  if (t === "послезавтра") {
    const d = new Date(today);
    d.setDate(d.getDate() + 2);
    return fmt(d);
  }

  const dm = t.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/);
  if (dm) {
    const year = dm[3] ? (dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : String(today.getFullYear());
    return `${year}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  }

  return null;
}

async function executeStructuredVoiceAction(
  ctx: Context,
  userId: number,
  action: VoiceAction
): Promise<string> {
  switch (action.type) {
    case "task": {
      const due = parseDueDateToken(action.due_date);
      const task = tasks.addTask(userId, action.text, due);
      const dueStr = due ? ` (до ${due})` : "";
      return `📋 Задача #${task.id} добавлена${dueStr}:\n${action.text}`;
    }
    case "task_delegate": {
      const due = parseDueDateToken(action.due_date);
      const prefixed = `[${action.assignee}] ${action.text}`;
      const task = tasks.addTask(userId, prefixed, due);
      const dueStr = due ? ` (до ${due})` : "";
      return `📋 Задача #${task.id} для ${action.assignee}${dueStr}:\n${action.text}`;
    }
    case "task_done": {
      return tasks.formatTaskCompleteReply(
        tasks.completeTaskByTarget(userId, { id: action.id, query: action.text })
      );
    }
    case "task_del": {
      return handleTaskDeleteWithConfirmation(ctx, userId, {
        id: action.id,
        query: action.text,
      });
    }
    case "reminder": {
      const when = action.when ?? "";
      const parsed = reminders.tryParseReminderFromText(
        `${when} ${action.text}`.trim(),
        config.timezone
      );
      if (!parsed) {
        return `⏰ Напоминание «${action.text}» — время не распознано. Уточни в тексте.`;
      }
      await pendingReminders.startPendingReminder(ctx, parsed.text, parsed.date);
      return `⏰ Напоминание готовится: ${parsed.text}`;
    }
    case "reminder_del": {
      return handleReminderDeleteWithConfirmation(ctx, userId, {
        id: action.id,
        query: action.text,
      });
    }
    case "note": {
      const note = notes.addNote(userId, action.text);
      return `📝 Заметка #${note.id} сохранена.`;
    }
    case "note_del": {
      return handleNoteDeleteWithConfirmation(ctx, userId, {
        id: action.id,
        query: action.text,
      });
    }
    case "search_ikea": {
      const search = await fetchIkeaPlSearch(action.query);
      return formatIkeaLinkedReply(action.query, search);
    }
    case "convert": {
      const from = action.from_cur.toUpperCase() as CurrencyCode;
      const to = action.to_cur.toUpperCase() as CurrencyCode;
      const result = await convertCurrency({
        amount: action.amount,
        from,
        to,
      });
      return result.ok ? result.text : result.error;
    }
    case "translate": {
      const req = parseTranslateRequest(
        `на ${action.tgt ?? "русский"}: ${action.text}`
      );
      const translation = await grok.chat(
        userId,
        buildTranslatePrompt(req),
        memory.getChatHistory(userId),
        ""
      );
      return formatTranslateReply(req, translation);
    }
    case "list_tasks": {
      const openTasks = tasks.getOpenTasks(userId);
      return `📋 Задачи:\n\n${tasks.formatTasksList(openTasks)}`;
    }
    case "list_reminders": {
      const upcoming = reminders.getUpcomingReminders(userId);
      return `🔔 Напоминания:\n\n${reminders.formatRemindersList(upcoming, config.timezone)}`;
    }
    case "list_notes": {
      const list = notes.listNotes(userId);
      return `📝 Заметки:\n\n${notes.formatNotesList(list)}`;
    }
    default:
      return "Не понял команду.";
  }
}

export async function handleVoiceMessage(ctx: Context): Promise<void> {
  if (!ctx.from) return;

  const userId = ctx.from.id;
  const isPrivate = ctx.chat?.type === "private";

  if (!isPrivate) {
    const groupCheck = checkGroupMessage(ctx, "");
    if (!groupCheck.shouldRespond) return;
  }

  if (!isGroqSttAvailable()) {
    await ctx.reply(
      "🎙 Голос работает только через Groq Whisper.\n" +
        "Добавь GROQ_API_KEY в .env (console.groq.com).\n\n" +
        "Всё остальное — через Grok."
    );
    return;
  }

  const voice = ctx.message?.voice ?? ctx.message?.audio;
  if (!voice) return;

  const progress = new ThinkingProgress(
    ctx,
    (await ctx.reply("🎙 Groq: распознаю голос...")).message_id
  );

  try {
    const audio = await downloadFile(ctx.api, voice.file_id);
    const transcript = await transcribeVoice(audio);

    await progress.step(
      `📝 «${transcript.slice(0, 70)}${transcript.length > 70 ? "…" : ""}»`
    );
    await progress.step("🤖 Разбираю команды...");

    let actions = await parseVoiceIntents(userId, transcript);

    const delegate = tryParseDelegateTask(ctx, transcript);
    if (delegate) {
      const name =
        delegate.person.display_name ??
        delegate.person.first_name ??
        people.formatPersonShort(delegate.person);
      actions = [
        { type: "task_delegate", text: delegate.taskText, assignee: name },
        ...actions.filter((a) => a.type !== "task"),
      ];
    }

    const structured = actions.filter((a) => a.type !== "chat");
    const chatTexts = actions
      .filter((a): a is Extract<VoiceAction, { type: "chat" }> => a.type === "chat")
      .map((a) => a.text);

    const structuredResults: string[] = [];

    if (structured.length > 0) {
      await progress.step(`⚡ Выполняю ${structured.length} действий...`);
      for (const action of structured) {
        structuredResults.push(await executeStructuredVoiceAction(ctx, userId, action));
      }
    }

    logVoicePipeline(userId, {
      transcript,
      actions,
      results: structuredResults,
    });

    const saveVoiceExchange = (reply: string) => {
      memory.saveMessage(userId, "user", transcript);
      memory.saveMessage(userId, "assistant", sanitizeAssistantReply(reply));
    };

    if (structuredResults.length > 0 && chatTexts.length === 0) {
      const reply = structuredResults.join("\n\n");
      saveVoiceExchange(reply);
      await sendLongMessage(ctx, progress.id, reply);
      return;
    }

    if (structuredResults.length === 0 && chatTexts.length > 0) {
      if (looksLikeVoiceStructuredCommand(transcript)) {
        await progress.replace(`🎙 «${transcript.slice(0, 80)}»`);
        await askVoiceClarification(ctx, userId, transcript);
        return;
      }

      await progress.replace("🤖 Grok думает...");
      const result = await handleSmartChat(ctx, userId, chatTexts.join("\n"), {
        thinkingId: progress.id,
        knowledgeScope: "user",
      });
      saveVoiceExchange(result.reply);
      return;
    }

    if (structuredResults.length > 0 && chatTexts.length > 0) {
      await progress.replace("🤖 Grok думает...");
      const result = await handleSmartChat(ctx, userId, chatTexts.join("\n"), {
        thinkingId: progress.id,
        knowledgeScope: "user",
        suppressReplyDisplay: true,
      });
      const reply = [...structuredResults, result.reply].join("\n\n");
      saveVoiceExchange(reply);
      await sendLongMessage(ctx, progress.id, reply);
      return;
    }

    await progress.replace("🤖 Grok думает...");
    const result = await handleSmartChat(ctx, userId, transcript, {
      thinkingId: progress.id,
      knowledgeScope: "user",
    });
    saveVoiceExchange(result.reply);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Ошибка";
    await progress.replace(`❌ ${msg}`);
  }
}

function parseVisionQuery(visionResult: string): string | null {
  if (/НЕТ\s+ДАННЫХ/i.test(visionResult)) return null;

  const articleMatch = visionResult.match(/АРТИКУЛ:\s*(\d+)/i);
  if (articleMatch) return articleMatch[1];

  const nameMatch = visionResult.match(/НАЗВАНИЕ:\s*(.+)/i);
  if (nameMatch) return nameMatch[1].trim();

  return visionResult.split("|")[0]?.trim() || null;
}

export async function handlePhotoMessage(ctx: Context): Promise<void> {
  if (!ctx.from || !ctx.message?.photo?.length) return;

  const isPrivate = ctx.chat?.type === "private";

  if (!isPrivate) {
    const caption = ctx.message.caption?.trim() ?? "";
    const groupCheck = checkGroupMessage(ctx, caption);
    if (!groupCheck.shouldRespond) return;
    if (caption && groupCheck.cleanText) {
      const { routeMediaCaption } = await import("./messages.js");
      await routeMediaCaption(ctx, groupCheck.cleanText);
      return;
    }
  }

  const progress = new ThinkingProgress(
    ctx,
    (await ctx.reply("🤖 Grok: анализирую фото...")).message_id
  );

  try {
    const photo = ctx.message.photo.at(-1)!;
    const buf = await downloadFile(ctx.api, photo.file_id);
    const imageB64 = buf.toString("base64");

    await progress.step("🔍 Распознаю товар IKEA...");
    const vision = await analyzeIkeaPhotoGrok(imageB64);
    const query = parseVisionQuery(vision);

    if (!query) {
      await progress.replace(
        "🤷 Grok не распознал товар IKEA.\nСфотографируй ценник или штрихкод крупнее."
      );
      return;
    }

    await progress.step(`🔍 Ищу «${query}» на IKEA Poland...`);
    const search = await fetchIkeaPlSearch(query);
    const reply = formatIkeaLinkedReply(query, search, {});

    await sendLongMessage(
      ctx,
      progress.id,
      `📷 Grok: ${vision}\n\n${reply}\n\n👁 Отслеживать цену: /watch ${query}`
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Ошибка";
    await progress.replace(`❌ ${msg}`);
  }
}

export function registerMediaHandlers(bot: Bot<Context>): void {
  bot.on("message:voice", (ctx) => void handleVoiceMessage(ctx));
  bot.on("message:audio", (ctx) => void handleVoiceMessage(ctx));
  bot.on("message:photo", (ctx) => void handlePhotoMessage(ctx));
}