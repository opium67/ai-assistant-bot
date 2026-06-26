import type { Api, Context } from "grammy";
import { config } from "../config.js";
import * as people from "./people.js";
import * as reminders from "./reminders.js";
import * as tasks from "./tasks.js";
import * as pendingReminders from "./pending-reminders.js";
import { privateChatHint } from "./reminder-delivery.js";
import { looksLikePostReminderToGroup } from "./group-post-resolver.js";

export type TeamActionType = "ping" | "dm" | "reminder" | "task" | "list_tasks";

export interface ParsedTeamAction {
  type: TeamActionType;
  targetHint: string;
  payload: string;
}

function isSelfHint(hint: string): boolean {
  const t = hint.trim().toLowerCase();
  return !t || t === "меня" || t === "себя" || t === "me" || t === "мне";
}

export function tryParseTeamAction(text: string): ParsedTeamAction | null {
  if (looksLikePostReminderToGroup(text)) return null;

  const trimmed = text.trim();

  const replyDm = trimmed.match(
    /^(?:напиши|передай|скажи)\s+(?:ему|ей|его|её)\s+(?:в\s+)?(?:лс|личк[ауе]?)\s+(.+)$/i
  );
  if (replyDm?.[1]) {
    return { type: "dm", targetHint: "ему", payload: replyDm[1].trim() };
  }

  const replyPing = trimmed.match(
    /^(?:пингани|позови|тегни)\s+(?:его|её|ему|ей)(?:\s+(.+))?$/i
  );
  if (replyPing) {
    return {
      type: "ping",
      targetHint: "ему",
      payload: replyPing[1]?.trim() || "",
    };
  }

  const dmPatterns: Array<{ regex: RegExp; target: number; payload: number }> = [
    {
      regex:
        /^(?:напиши|отправь|передай|скажи)\s+(@?\S+)\s+(?:в\s+)?(?:лс|личк[ауе]?|личные|личку|dm)\s+(.+)$/i,
      target: 1,
      payload: 2,
    },
    {
      regex:
        /^(?:напиши|отправь)\s+(?:в\s+)?(?:лс|личк[ауе]?|личные|личку)\s+(@?\S+)\s+(.+)$/i,
      target: 2,
      payload: 3,
    },
    {
      regex:
        /^(?:напиши|отправь|передай)\s+(@?\S+)\s+(?:сообщение|текст)[:\s]+(.+)$/i,
      target: 1,
      payload: 2,
    },
  ];

  for (const { regex, target, payload } of dmPatterns) {
    const match = trimmed.match(regex);
    if (match?.[target] && match?.[payload] && !isSelfHint(match[target])) {
      return {
        type: "dm",
        targetHint: match[target],
        payload: match[payload].trim(),
      };
    }
  }

  const pingPatterns: Array<{ regex: RegExp; target: number; payload?: number }> = [
    {
      regex:
        /^(?:пингани|пингуй|позови|тегни|кликни|отправь\s+пинг)\s+(@?\S+)(?:\s+(.+))?$/i,
      target: 1,
      payload: 2,
    },
    {
      regex: /^(?:пингани|позови)\s+(@?\S+)\s+(?:чтобы|чтоб)\s+(.+)$/i,
      target: 1,
      payload: 2,
    },
  ];

  for (const pattern of pingPatterns) {
    const match = trimmed.match(pattern.regex);
    if (match?.[pattern.target] && !isSelfHint(match[pattern.target])) {
      return {
        type: "ping",
        targetHint: match[pattern.target],
        payload: (pattern.payload ? match[pattern.payload] : "")?.trim() || "",
      };
    }
  }

  const listTasksMatch = trimmed.match(
    /^(?:покажи\s+)?(?:открой\s+)?задачи\s+(?:у\s+)?(.+)$/i
  );
  if (listTasksMatch && !isSelfHint(listTasksMatch[1]) && !/^мои$/i.test(listTasksMatch[1].trim())) {
    return {
      type: "list_tasks",
      targetHint: listTasksMatch[1],
      payload: "",
    };
  }

  const taskMatch = trimmed.match(
    /^(?:добавь|поставь|создай|запиши)\s+задач[уеи]\s+(?:для\s+)?(@?\S+)[:\s]+(.+)$/i
  );
  if (taskMatch && !isSelfHint(taskMatch[1])) {
    return {
      type: "task",
      targetHint: taskMatch[1],
      payload: taskMatch[2].trim(),
    };
  }

  const reminderPatterns = [
    /^(?:напомни|запланируй|поставь\s+напоминание)(?:\s+для)?\s+(?:для\s+)?(@?\S+)\s+(.+)$/i,
    /^(?:сделай|создай)\s+напоминание(?:\s+для)?\s+(?:для\s+)?(@?\S+)\s+(.+)$/i,
  ];

  for (const regex of reminderPatterns) {
    const match = trimmed.match(regex);
    if (match?.[1] && match?.[2] && !isSelfHint(match[1])) {
      const tail = match[2].trim();
      if (reminders.looksLikeListRemindersIntent(trimmed)) continue;
      return {
        type: "reminder",
        targetHint: match[1],
        payload: tail,
      };
    }
  }

  return null;
}

export function looksLikeTeamAction(text: string): boolean {
  return tryParseTeamAction(text) !== null;
}

/** В группе только пинг остаётся в чате — остальное уходит в личку */
export function isGroupOnlyTeamAction(text: string): boolean {
  return tryParseTeamAction(text)?.type === "ping";
}

function mentionHtml(person: people.Person): string {
  const name =
    person.display_name ?? person.first_name ?? person.username ?? "коллега";
  if (person.username) {
    return `@${person.username}`;
  }
  return `<a href="tg://user?id=${person.telegram_id}">${name}</a>`;
}

async function sendDm(
  api: Api,
  targetId: number,
  body: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    await api.sendMessage(targetId, body, { link_preview_options: { is_disabled: true } });
    return { ok: true };
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "error_code" in error &&
      (error as { error_code: number }).error_code;

    if (code === 403) {
      return {
        ok: false,
        error: `не могу написать в личку — человек не открыл бота. ${privateChatHint()}`,
      };
    }
    return { ok: false, error: "не удалось отправить сообщение" };
  }
}

async function executePing(
  ctx: Context,
  person: people.Person,
  note: string
): Promise<string> {
  const sender = people.senderDisplayName(ctx);
  const targetLabel = people.formatPersonShort(person);
  const noteText = note ? `\n📝 ${note}` : "";

  if (ctx.chat?.type === "group" || ctx.chat?.type === "supergroup") {
    const mention = mentionHtml(person);
    await ctx.reply(`📣 ${mention}, ${sender} зовёт!${noteText}`, {
      parse_mode: person.username ? undefined : "HTML",
    });
    return `📣 Пинганул ${targetLabel} в группе${note ? `: «${note}»` : ""}`;
  }

  const dm = await sendDm(
    ctx.api,
    person.telegram_id,
    `📣 ${sender} зовёт тебя!${noteText}`
  );

  if (!dm.ok) {
    return `⚠️ ${targetLabel}: ${dm.error}`;
  }

  return `📣 Пинганул ${targetLabel} в личку${note ? `: «${note}»` : ""}`;
}

async function executeDm(
  ctx: Context,
  person: people.Person,
  message: string
): Promise<string> {
  const sender = people.senderDisplayName(ctx);
  const targetLabel = people.formatPersonShort(person);
  const body = `📩 Сообщение от ${sender}:\n\n${message}`;

  const dm = await sendDm(ctx.api, person.telegram_id, body);
  if (!dm.ok) {
    return `⚠️ Не смог написать ${targetLabel}: ${dm.error}`;
  }

  return `✅ Написал ${targetLabel} в личку:\n«${message}»`;
}

async function executeListTasks(
  ctx: Context,
  person: people.Person
): Promise<string> {
  const list = tasks.getOpenTasks(person.telegram_id);
  const label = people.formatPersonShort(person);
  return `📋 Задачи ${label}:\n\n${tasks.formatTasksList(list)}`;
}

async function executeTask(
  ctx: Context,
  person: people.Person,
  taskText: string
): Promise<string> {
  const sender = people.senderDisplayName(ctx);
  const task = tasks.addTask(person.telegram_id, taskText);
  const targetLabel = people.formatPersonShort(person);

  const notify = await sendDm(
    ctx.api,
    person.telegram_id,
    `📋 ${sender} поставил тебе задачу #${task.id}:\n${taskText}`
  );

  if (!notify.ok) {
    return (
      `✅ Задача #${task.id} для ${targetLabel} создана, но уведомить в лс не смог.\n` +
      `Причина: ${notify.error}`
    );
  }

  return `✅ Задача #${task.id} для ${targetLabel}:\n${taskText}`;
}

async function executeReminder(
  ctx: Context,
  person: people.Person,
  timeTail: string
): Promise<string> {
  const parsed = reminders.tryParseReminderFromText(
    `напомни ${timeTail}`,
    config.timezone
  );

  if (!parsed) {
    return (
      `Не понял время для ${people.formatPersonShort(person)}.\n` +
      `Примеры:\n` +
      `• напомни @user завтра в 10:00 оплата\n` +
      `• напомни Саше через 30 мин позвонить`
    );
  }

  const sender = people.senderDisplayName(ctx);
  const reminderText = parsed.text.startsWith("От ")
    ? parsed.text
    : `От ${sender}: ${parsed.text}`;

  const isGroup =
    ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

  if (isGroup) {
    await pendingReminders.startPendingTeamReminder(
      ctx,
      person.telegram_id,
      reminderText,
      parsed.date
    );
    return "";
  }

  const item = reminders.addReminder(
    person.telegram_id,
    reminderText,
    parsed.date,
    null,
    ctx.from!.id
  );
  const when = parsed.date.toLocaleString("ru-RU", { timeZone: config.timezone });

  const notify = await sendDm(
    ctx.api,
    person.telegram_id,
    `🔔 ${sender} поставил напоминание #${item.id} на ${when}:\n${parsed.text}`
  );

  let reply =
    `✅ Напоминание #${item.id} для ${people.formatPersonShort(person)}\n` +
    `⏰ ${when}\n📝 ${parsed.text}`;

  if (!notify.ok) {
    reply += `\n\n⚠️ Уведомить в лс не смог: ${notify.error}`;
  }

  return reply;
}

export async function tryHandleTeamAction(
  ctx: Context,
  text: string
): Promise<boolean> {
  if (!ctx.from) return false;

  people.syncPersonFromContext(ctx);

  const action = tryParseTeamAction(text);
  if (!action) return false;

  let targets = people.findPersonsByHint(ctx, action.targetHint);
  if (targets.length === 0) {
    const roleHint = people.extractRoleHintFromText(text);
    if (roleHint) targets = people.findPersonsByHint(ctx, roleHint);
  }
  if (targets.length === 0) {
    const list = people.listPeople(10);
    await ctx.reply(
      `Не нашёл человека «${action.targetHint}».\n\n` +
        `Известные:\n${people.formatPeopleList(list)}\n\n` +
        `Роли: тех = Саша, владельцы = остальные\n` +
        `Обучи: запомни про @username имя и роль`
    );
    return true;
  }

  if (
    targets.length === 1 &&
    targets[0].telegram_id === ctx.from.id &&
    action.type !== "reminder"
  ) {
    await ctx.reply("Это ты сам — уточни, кому именно отправить.");
    return true;
  }

  const replies: string[] = [];
  for (const person of targets) {
    switch (action.type) {
      case "ping":
        replies.push(await executePing(ctx, person, action.payload));
        break;
      case "dm":
        replies.push(await executeDm(ctx, person, action.payload));
        break;
      case "task":
        replies.push(await executeTask(ctx, person, action.payload));
        break;
      case "list_tasks":
        replies.push(await executeListTasks(ctx, person));
        break;
      case "reminder": {
        const reply = await executeReminder(ctx, person, action.payload);
        if (!reply) return true;
        replies.push(reply);
        break;
      }
    }
  }

  await ctx.reply(replies.join("\n\n"));
  return true;
}