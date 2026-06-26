import type { Api, Context } from "grammy";
import { NO_LINK_PREVIEW, sanitizeAssistantReply } from "../utils/reply-format.js";
import { sanitizeGroupPostContent } from "./reply-routing.js";
import { getPrimaryGroupChatId } from "./group-chat.js";
import { sendToUserDm } from "../utils/chat-target.js";

export async function sendToGroupChat(
  api: Api,
  groupChatId: number,
  text: string
): Promise<void> {
  const body = sanitizeGroupPostContent(sanitizeAssistantReply(text));
  if (!body) return;
  await api.sendMessage(groupChatId, body, NO_LINK_PREVIEW);
}

export async function confirmPostedToGroup(
  ctx: Context,
  preview: string,
  _groupChatId: number
): Promise<void> {
  const short =
    preview.length > 200 ? `${preview.slice(0, 200)}…` : preview;
  await sendToUserDm(ctx, `✅ В группе опубликовано:\n\n${short}`);
}

export function buildGroupPostContext(): string {
  return (
    `\n\n[Публикация в группу Grandis Group]\n` +
    `Пользователь в личке кратко описал, ЧТО нужно сообщить команде — не копируй его слова дословно.\n` +
    `Сформулируй готовое сообщение для коллег: ясно, дружелюбно, по делу — как объявление, напоминание или информация от человека.\n` +
    `Дополни смысл при необходимости (приветствие, контекст, вежливое завершение), но не выдумывай факты.\n` +
    `Верни ТОЛЬКО готовый текст для группы — без кавычек, без «бот», без «читаю контекст», без «напишу/отправлю в группу», без вопросов и служебных фраз.`
  );
}

export function buildGroupPostRevisionContext(
  currentDraft: string,
  instruction: string
): string {
  return (
    `\n\n[Правка сообщения для группы]\n` +
    `Текущий черновик:\n${currentDraft}\n\n` +
    `Правка от пользователя: ${instruction}\n` +
    `Учти правку и верни обновлённый текст для группы — только готовое сообщение, без пояснений.`
  );
}

const META_GROUP_POST =
  /^(?:читаю|разбираюсь|обрабатываю|ищу|сейчас\s+(?:ищу|читаю)|запомнил)/i;

export function isMetaGroupPostBody(text: string): boolean {
  const t = text.trim();
  if (t.length < 12) return true;
  if (META_GROUP_POST.test(t)) return true;
  if (/читаю\s+полный\s+контекст/i.test(t)) return true;
  if (/данные\s+поиска/i.test(t) && t.length < 160) return true;
  if (/в\s+том\s+числе\s+про\s+напоминани/i.test(t) && t.length < 200) return true;
  return false;
}

export function finalizeGroupPostBody(raw: string): string {
  let text = sanitizeAssistantReply(raw);

  text = text
    .replace(/^(?:конечно|хорошо|ладно|окей|понял)[!,.\s]*/i, "")
    .replace(
      /^(?:я\s+)?(?:напишу|отправлю|опубликую|сейчас\s+напишу)[^.!\n]*[.!]?\s*/i,
      ""
    )
    .replace(
      /^(?:@?бот[,]?\s+)?(?:(?:потом|сейчас)\s+)?(?:напиши|пиши|скажи|отправь)\s+(?:в\s+)?(?:групп[уе]|чат)[^.!\n]*[.!]?\s*/gi,
      ""
    )
    .replace(/^читаю\s+полный\s+контекст[^.!\n]*[.!]?\s*/i, "")
    .replace(/^разбираюсь[^.!\n]*[.!]?\s*/i, "");

  const body = sanitizeGroupPostContent(text);
  if (isMetaGroupPostBody(body)) return "";
  return body;
}

export async function postCleanTextToGroup(
  ctx: Context,
  content: string
): Promise<boolean> {
  const groupId = getPrimaryGroupChatId();
  if (!groupId || !ctx.from) return false;

  const body = finalizeGroupPostBody(content);
  if (body.length < 1) return false;

  await sendToGroupChat(ctx.api, groupId, body);
  await confirmPostedToGroup(ctx, body, groupId);
  return true;
}

