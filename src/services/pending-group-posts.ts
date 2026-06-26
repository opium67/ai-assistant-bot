import type { Context } from "grammy";
import { db } from "../db/database.js";
import * as learning from "./learning.js";
import * as memory from "./memory.js";
import { handleSmartChat } from "./smart-assistant.js";
import { sendToUserDm } from "../utils/chat-target.js";
import { looksLikePostToGroupRequest } from "./reply-routing.js";
import {
  buildGroupPostContext,
  buildGroupPostRevisionContext,
  confirmPostedToGroup,
  finalizeGroupPostBody,
  sendToGroupChat,
} from "./post-to-group.js";

export interface PendingGroupPost {
  user_id: number;
  chat_id: number;
  original_prompt: string;
  draft_body: string;
  group_chat_id: number;
  created_at: string;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_group_posts (
    user_id INTEGER NOT NULL,
    chat_id INTEGER NOT NULL,
    original_prompt TEXT NOT NULL,
    draft_body TEXT NOT NULL,
    group_chat_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, chat_id)
  );
`);

function getPending(userId: number, chatId: number): PendingGroupPost | undefined {
  return db
    .prepare(
      `SELECT user_id, chat_id, original_prompt, draft_body, group_chat_id, created_at
       FROM pending_group_posts
       WHERE user_id = ? AND chat_id = ?`
    )
    .get(userId, chatId) as PendingGroupPost | undefined;
}

export function savePending(
  userId: number,
  chatId: number,
  originalPrompt: string,
  draftBody: string,
  groupChatId: number
): void {
  db.prepare(
    `INSERT INTO pending_group_posts (user_id, chat_id, original_prompt, draft_body, group_chat_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, chat_id) DO UPDATE SET
       original_prompt = excluded.original_prompt,
       draft_body = excluded.draft_body,
       group_chat_id = excluded.group_chat_id,
       created_at = datetime('now')`
  ).run(userId, chatId, originalPrompt.trim(), draftBody.trim(), groupChatId);
}

export function updateDraft(userId: number, chatId: number, draftBody: string): void {
  db.prepare(
    `UPDATE pending_group_posts SET draft_body = ?, created_at = datetime('now')
     WHERE user_id = ? AND chat_id = ?`
  ).run(draftBody.trim(), userId, chatId);
}

export function clearPending(userId: number, chatId: number): void {
  db.prepare(`DELETE FROM pending_group_posts WHERE user_id = ? AND chat_id = ?`).run(
    userId,
    chatId
  );
}

export function hasPending(userId: number, chatId: number): boolean {
  return Boolean(getPending(userId, chatId));
}

export type GroupPostConfirmation =
  | { action: "approve" }
  | { action: "reject" }
  | { action: "revise"; instruction: string };

export function parseGroupPostConfirmation(text: string): GroupPostConfirmation | null {
  const t = text.trim();

  if (
    /^(?:да|yes|ок|окей|ага|угу|подходит|верно|отправляй|публикуй|\+|давай)$/i.test(
      t
    )
  ) {
    return { action: "approve" };
  }

  if (/^(?:нет|no|не\s+надо|отмена|отмени)$/i.test(t)) {
    return { action: "reject" };
  }

  const reviseMatch = t.match(
    /^(?:исправь|измени|переделай|сделай|поправь)(?:\s+на)?\s*[,:—-]?\s*(.+)$/i
  );
  if (reviseMatch?.[1]?.trim()) {
    return { action: "revise", instruction: reviseMatch[1].trim() };
  }

  const noButMatch = t.match(/^нет[,.\s]+(.+)$/i);
  if (noButMatch?.[1] && noButMatch[1].trim().length >= 3) {
    return { action: "revise", instruction: noButMatch[1].trim() };
  }

  const betterMatch = t.match(/^лучше\s*[,:—-]?\s*(.+)$/i);
  if (betterMatch?.[1]?.trim()) {
    return { action: "revise", instruction: betterMatch[1].trim() };
  }

  return null;
}

export async function askGroupPostConfirmation(
  ctx: Context,
  draft: string
): Promise<void> {
  await sendToUserDm(
    ctx,
    `📢 Сообщение для группы:\n\n${draft}\n\n` +
      `Отправить в группу?\n` +
      `• да — опубликовать\n` +
      `• нет — отменить\n` +
      `• исправь: ... — переделать (например: «исправь: созвон в 11»)`
  );
}

async function regenerateDraft(
  ctx: Context,
  userId: number,
  pending: PendingGroupPost,
  instruction: string
): Promise<string | null> {
  const thinking = await sendToUserDm(ctx, "✍️ Переделываю сообщение...");

  const memoryContext =
    learning.buildLearningContext(userId, ctx.chat?.id) +
    buildGroupPostContext() +
    buildGroupPostRevisionContext(pending.draft_body, instruction);

  try {
    const result = await handleSmartChat(ctx, userId, pending.original_prompt, {
      thinkingId: thinking.message_id,
      knowledgeScope: "user",
      memoryContextOverride: memoryContext,
      suppressReplyDisplay: true,
    });

    memory.saveMessage(userId, "user", `исправь: ${instruction}`);
    const body = finalizeGroupPostBody(result.reply);
    if (body) {
      memory.saveMessage(userId, "assistant", body);
    }
    return body || null;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Неизвестная ошибка";
    await sendToUserDm(ctx, `❌ Не получилось переделать: ${message}`);
    return null;
  }
}

function dmChatId(userId: number): number {
  return userId;
}

export async function tryFinalizePendingGroupPost(
  ctx: Context,
  text: string
): Promise<boolean> {
  const userId = ctx.from!.id;
  const pending = getPending(userId, dmChatId(userId));
  if (!pending) return false;

  if (looksLikePostToGroupRequest(text)) {
    clearPending(userId, dmChatId(userId));
    return false;
  }

  const parsed = parseGroupPostConfirmation(text);
  if (!parsed) {
    await ctx.reply(
      "Жду ответ по черновику:\n" +
        "• да — отправить в группу\n" +
        "• нет — отменить\n" +
        "• исправь: ... — переделать текст"
    );
    return true;
  }

  if (parsed.action === "reject") {
    clearPending(userId, dmChatId(userId));
    await ctx.reply("❌ Публикация в группу отменена.");
    return true;
  }

  if (parsed.action === "approve") {
    clearPending(userId, dmChatId(userId));
    await sendToGroupChat(ctx.api, pending.group_chat_id, pending.draft_body);
    await confirmPostedToGroup(ctx, pending.draft_body, pending.group_chat_id);
    return true;
  }

  const newDraft = await regenerateDraft(ctx, userId, pending, parsed.instruction);
  if (!newDraft) {
    await ctx.reply("Черновик не изменился. Напиши «исправь: ...» ещё раз или «нет» для отмены.");
    return true;
  }

  updateDraft(userId, dmChatId(userId), newDraft);
  await askGroupPostConfirmation(ctx, newDraft);
  return true;
}