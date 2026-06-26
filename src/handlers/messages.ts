import type { Bot, Context } from "grammy";
import * as learning from "../services/learning.js";
import * as memory from "../services/memory.js";
import * as reminders from "../services/reminders.js";
import * as pendingReminders from "../services/pending-reminders.js";
import * as pendingGroupPosts from "../services/pending-group-posts.js";
import { pickThinkingLabel } from "../utils/thinking.js";
import { looksLikeExplicitWebSearch } from "../services/web-search.js";
import {
  handleSmartChat,
  sendLongMessage,
} from "../services/smart-assistant.js";
import fs from "node:fs";
import path from "node:path";
import { handlePersonPhrases } from "./people.js";
import { checkGroupMessage } from "../utils/group-trigger.js";
import { buildModeHintContext, detectModeHint, tryHandleIntent } from "../services/intents.js";
import {
  isGroupOnlyTeamAction,
  tryHandleTeamAction,
} from "../services/team-actions.js";
import * as people from "../services/people.js";
import {
  applyReplyTarget,
  isDmBlocked,
  isGroupChat,
  prepareDmContext,
  privateChatInvite,
  sendToUserDm,
  setResponseChatId,
} from "../utils/chat-target.js";
import {
  looksLikePostToGroupOnly,
  parseMessageRouting,
  postToGroupHelpReply,
  resolveReplyTarget,
} from "../services/reply-routing.js";
import {
  buildGroupPostContext,
  finalizeGroupPostBody,
  isMetaGroupPostBody,
} from "../services/post-to-group.js";
import {
  enrichGroupPostPrompt,
  looksLikePostReminderToGroup,
} from "../services/group-post-resolver.js";
import {
  getPrimaryGroupChatId,
  touchPrimaryGroupChatId,
} from "../services/group-chat.js";
import { config } from "../config.js";
import { sanitizeAssistantReply } from "../utils/reply-format.js";
import { looksLikePraise, pickPraiseReply } from "../services/praise.js";
import { tryHandleShutdown } from "../services/shutdown.js";
import * as recurring from "../services/recurring-reminders.js";
import { mediaUnsupportedReply, type MediaKind } from "../utils/media-reply.js";
import { tryHandleMenuButton, tryHandleMenuSession } from "./menu.js";
import { askGrokFallback } from "../services/grok-fallback.js";

function debugGroupLog(line: string): void {
  if (process.env.GROUP_DEBUG !== "1") return;
  const logPath = path.join(config.projectDir, "data", "group-debug.log");
  fs.appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`);
}

function knowledgeScope(ctx: Context): learning.KnowledgeScope {
  return ctx.chat?.type === "group" || ctx.chat?.type === "supergroup"
    ? "group"
    : "user";
}

function thinkingLabel(prompt: string, postToGroupMode = false): string {
  return pickThinkingLabel(prompt, { postToGroupMode });
}

interface TextPromptOptions {
  notifyCtx?: Context;
  extraMemoryContext?: string;
  /** Готовим текст в личке, в группу — только чистый результат */
  postToGroupMode?: boolean;
  /** Готовый черновик без Grok (например, из последнего напоминания) */
  groupPostDirectDraft?: string;
}

async function handleTextPrompt(
  ctx: Context,
  userId: number,
  prompt: string,
  options: TextPromptOptions = {}
): Promise<void> {
  const notifyCtx = options.notifyCtx ?? ctx;

  if (!options.postToGroupMode) {
    if (await handlePersonPhrases(ctx, prompt)) return;
    if (await tryHandleTeamAction(ctx, prompt)) return;
    if (await tryHandleIntent(ctx, prompt)) return;
  }

  if (!options.postToGroupMode && recurring.looksLikeListRecurringIntent(prompt)) {
    await ctx.reply(recurring.buildRecurringReply(userId));
    return;
  }

  const deleteRecurringId =
    !options.postToGroupMode && recurring.tryParseDeleteRecurring(prompt);
  if (deleteRecurringId) {
    const ok = recurring.deleteRecurringReminder(userId, deleteRecurringId);
    await ctx.reply(
      ok
        ? `🗑 Повторяющееся напоминание #${deleteRecurringId} отключено`
        : `Повтор #${deleteRecurringId} не найден`
    );
    return;
  }

  const parsedRecurring =
    !options.postToGroupMode && recurring.tryParseRecurringFromText(prompt);
  if (parsedRecurring) {
    const item = recurring.addRecurringReminder(
      userId,
      parsedRecurring,
      null,
      null,
      ctx.chat?.id ?? null
    );
    await ctx.reply(
      `🔁 Повторяющееся напоминание #${item.id} создано.\n` +
        `Пришлю в личку по расписанию.\n\n` +
        recurring.formatRecurringList([item])
    );
    return;
  }

  if (!options.postToGroupMode && reminders.looksLikeListRemindersIntent(prompt)) {
    await ctx.reply(reminders.buildRemindersReply(userId, config.timezone));
    return;
  }

  const reminderParsed = !options.postToGroupMode
    ? reminders.tryParseReminderFromText(prompt, config.timezone)
    : null;
  if (reminderParsed) {
    await pendingReminders.startPendingReminder(ctx, reminderParsed.text, reminderParsed.date);
    return;
  }

  if (!options.postToGroupMode && reminders.looksLikeReminderIntent(prompt)) {
    await askGrokFallback(
      ctx,
      userId,
      prompt,
      "Похоже на напоминание, но время не распознано — помоги пользователю"
    );
    return;
  }

  const teachText = !options.postToGroupMode && learning.tryParseTeachFromText(prompt);
  if (teachText) {
    const parsed = learning.parseLearnInput(teachText);
    const item = learning.addKnowledge(userId, parsed.content, {
      category: parsed.category,
      scope: knowledgeScope(ctx),
      chatId: ctx.chat?.id,
    });
    await ctx.reply(`📚 Запомнил #${item.id}:\n${parsed.content}`);
    return;
  }

  setResponseChatId(notifyCtx, userId);

  const thinking = options.postToGroupMode
    ? await sendToUserDm(notifyCtx, thinkingLabel(prompt, true))
    : await notifyCtx.reply(thinkingLabel(prompt, options.postToGroupMode));

  const memoryContext =
    learning.buildLearningContext(userId, ctx.chat?.id) +
    buildModeHintContext(detectModeHint(prompt)) +
    (options.extraMemoryContext ?? "");

  try {
    if (options.postToGroupMode && options.groupPostDirectDraft) {
      const groupId = getPrimaryGroupChatId();
      if (!groupId) {
        await sendToUserDm(notifyCtx, "Группа не привязана.");
        return;
      }
      try {
        await notifyCtx.api.deleteMessage(notifyCtx.chat!.id, thinking.message_id);
      } catch {
        /* ignore */
      }
      pendingGroupPosts.savePending(
        userId,
        userId,
        prompt,
        options.groupPostDirectDraft,
        groupId
      );
      await pendingGroupPosts.askGroupPostConfirmation(
        notifyCtx,
        options.groupPostDirectDraft
      );
      return;
    }

    const result = await handleSmartChat(notifyCtx, userId, prompt, {
      thinkingId: thinking.message_id,
      forceWeb: looksLikeExplicitWebSearch(prompt),
      knowledgeScope: knowledgeScope(ctx),
      memoryContextOverride: memoryContext,
      suppressReplyDisplay: options.postToGroupMode,
    });

    memory.saveMessage(userId, "user", prompt);
    const cleanReply = sanitizeAssistantReply(result.reply);
    memory.saveMessage(userId, "assistant", cleanReply);

    if (options.postToGroupMode) {
      let body = finalizeGroupPostBody(cleanReply);

      if (!body || isMetaGroupPostBody(body)) {
        const enriched = enrichGroupPostPrompt(userId, prompt);
        if (enriched.directDraft) {
          body = enriched.directDraft;
        }
      }

      const groupId = getPrimaryGroupChatId();
      if (!body || !groupId) {
        await sendToUserDm(
          notifyCtx,
          "Не получилось выделить текст для группы. Напиши конкретнее, например:\n" +
            "«напиши в группу: напоминание — оплата коммуналки»"
        );
        return;
      }

      pendingGroupPosts.savePending(userId, userId, prompt, body, groupId);
      await pendingGroupPosts.askGroupPostConfirmation(notifyCtx, body);
      return;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Неизвестная ошибка";
    const errorText =
      `❌ Ошибка: ${message}\n\nПопробуй ещё раз через минуту.\nЕсли режим подписки: выполните grok login`;
    if (options.postToGroupMode) {
      await sendToUserDm(notifyCtx, errorText);
    } else {
      await sendLongMessage(notifyCtx, thinking.message_id, errorText);
    }
  }
}

interface RoutedPrompt {
  workCtx: Context;
  prompt: string;
  target: ReturnType<typeof resolveReplyTarget>;
  postToGroup: boolean;
  groupId: number | null;
}

function routePrompt(ctx: Context, rawPrompt: string): RoutedPrompt {
  if (isGroupChat(ctx)) {
    touchPrimaryGroupChatId(ctx.chat!.id);
  }

  const parsed = parseMessageRouting(rawPrompt);
  const groupId = isGroupChat(ctx) ? (ctx.chat?.id ?? null) : getPrimaryGroupChatId();
  const target = resolveReplyTarget(
    parsed.route,
    parsed.broadcast,
    parsed.postToGroup,
    isGroupChat(ctx),
    config.groupDmOnly
  );

  const skipTargetPatch = parsed.postToGroup && !isGroupChat(ctx);
  const workCtx =
    groupId && !skipTargetPatch ? applyReplyTarget(ctx, target, groupId) : ctx;

  return {
    workCtx,
    prompt: parsed.content,
    target,
    postToGroup: parsed.postToGroup || parsed.broadcast,
    groupId,
  };
}

export async function routeMediaCaption(ctx: Context, prompt: string): Promise<void> {
  if (!ctx.from) return;
  await handleRoutedPrompt(ctx, ctx.from.id, prompt);
}

async function handleRoutedPrompt(
  ctx: Context,
  userId: number,
  rawPrompt: string
): Promise<void> {
  if (looksLikePostToGroupOnly(rawPrompt)) {
    await ctx.reply(postToGroupHelpReply());
    return;
  }

  if (looksLikePostReminderToGroup(rawPrompt)) {
    const enriched = enrichGroupPostPrompt(userId, rawPrompt);
    const groupId = getPrimaryGroupChatId();
    if (!groupId) {
      await ctx.reply("📢 Группа не привязана. Напиши боту один раз в группе (@бот привет).");
      return;
    }
    if (enriched.directDraft) {
      const dmCtx = prepareDmContext(ctx);
      pendingGroupPosts.savePending(userId, userId, rawPrompt, enriched.directDraft, groupId);
      await pendingGroupPosts.askGroupPostConfirmation(dmCtx, enriched.directDraft);
      return;
    }
    await ctx.reply(
      "Не нашёл последнее напоминание в переписке.\n" +
        "Напиши конкретнее: «напиши в группу: оплата коммуналки»"
    );
    return;
  }

  const routed = routePrompt(ctx, rawPrompt);

  if (routed.postToGroup && !routed.groupId) {
    await ctx.reply(
      "📢 Группа не привязана.\n\n" +
        "Напиши боту один раз в группе (@бот привет) — или задай TELEGRAM_GROUP_CHAT_ID в .env.\n\n" +
        postToGroupHelpReply()
    );
    return;
  }

  if (
    isGroupChat(ctx) &&
    config.groupDmOnly &&
    routed.target === "dm_default" &&
    isGroupOnlyTeamAction(routed.prompt)
  ) {
    if (await tryHandleTeamAction(ctx, routed.prompt)) return;
  }

  if (routed.postToGroup && routed.groupId) {
    const dmCtx = prepareDmContext(ctx);
    const enriched = enrichGroupPostPrompt(userId, routed.prompt);
    await handleTextPrompt(ctx, userId, enriched.prompt, {
      notifyCtx: dmCtx,
      extraMemoryContext: buildGroupPostContext(),
      postToGroupMode: true,
      groupPostDirectDraft: enriched.directDraft ?? undefined,
    });
    return;
  }

  try {
    await handleTextPrompt(routed.workCtx, userId, routed.prompt);
  } catch (error) {
    if (isDmBlocked(error)) {
      await ctx.reply(privateChatInvite());
      return;
    }
    throw error;
  }
}

async function handleUnsupportedMedia(ctx: Context, kind: MediaKind): Promise<void> {
  if (!ctx.from) return;

  const caption =
    "caption" in ctx.message! && ctx.message.caption ? ctx.message.caption.trim() : "";

  if (caption) {
    const groupCheck = checkGroupMessage(ctx, caption);
    if (groupCheck.shouldRespond) {
      const prompt = groupCheck.cleanText;
      if (prompt) {
        await handleRoutedPrompt(ctx, ctx.from.id, prompt);
        return;
      }
    }
  }

  if (ctx.chat?.type === "private") {
    await ctx.reply(mediaUnsupportedReply(kind));
    return;
  }

  const groupCheck = checkGroupMessage(ctx, caption);
  if (groupCheck.shouldRespond) {
    await ctx.reply(mediaUnsupportedReply(kind));
  }
}

export function registerMessages(bot: Bot<Context>): void {
  bot.on("message:video", (ctx) => void handleUnsupportedMedia(ctx, "video"));
  bot.on("message:document", (ctx) => void handleUnsupportedMedia(ctx, "document"));
  bot.on("message:sticker", (ctx) => void handleUnsupportedMedia(ctx, "sticker"));

  bot.on("message:text", async (ctx) => {
    if (!ctx.from) return;

    const userId = ctx.from.id;
    const text = ctx.message.text;
    const chatType = ctx.chat?.type ?? "unknown";

    if (text.startsWith("/")) return;

    if (await tryHandleShutdown(ctx, text)) return;

    if (ctx.chat?.type === "private") {
      if (await pendingGroupPosts.tryFinalizePendingGroupPost(ctx, text)) return;

      if (await tryHandleMenuButton(ctx, text)) return;

      if (await tryHandleMenuSession(ctx, text)) return;
    }

    const pendingCtx =
      config.groupDmOnly &&
      isGroupChat(ctx) &&
      pendingReminders.hasPending(userId, ctx.chat!.id)
        ? prepareDmContext(ctx)
        : ctx;
    if (await pendingReminders.tryFinalizePendingReminder(pendingCtx, text)) return;

    if (looksLikePraise(text)) {
      const isPrivate = ctx.chat?.type === "private";
      const replyToBot = Boolean(ctx.message.reply_to_message?.from?.is_bot);
      if (isPrivate || replyToBot) {
        await ctx.reply(pickPraiseReply(ctx.from.first_name));
        return;
      }
    }

    const groupCheck = checkGroupMessage(ctx, text);
    debugGroupLog(
      `chat=${chatType} user=${userId} respond=${groupCheck.shouldRespond} reason=${groupCheck.reason ?? "-"} text=${text.slice(0, 80)}`
    );

    if (!groupCheck.shouldRespond) return;

    const prompt = groupCheck.cleanText;
    if (!prompt) return;

    people.syncPersonFromContext(ctx);
    await handleRoutedPrompt(ctx, userId, prompt);
  });
}