import type { Context } from "grammy";
import { getResponseChatId } from "./chat-target.js";

export class ThinkingProgress {
  private stepIndex = 0;

  constructor(
    private readonly ctx: Context,
    private readonly messageId: number
  ) {}

  async step(label: string): Promise<void> {
    this.stepIndex += 1;
    const chatId = getResponseChatId(this.ctx);
    if (!chatId) return;
    const text =
      this.stepIndex > 1 ? `${label} (${this.stepIndex})` : label;
    try {
      await this.ctx.api.editMessageText(chatId, this.messageId, text);
    } catch {
      /* ignore */
    }
  }

  async replace(label: string): Promise<void> {
    const chatId = getResponseChatId(this.ctx);
    if (!chatId) return;
    try {
      await this.ctx.api.editMessageText(chatId, this.messageId, label);
    } catch {
      /* ignore */
    }
  }

  get id(): number {
    return this.messageId;
  }
}

export async function startThinking(
  ctx: Context,
  label: string
): Promise<ThinkingProgress> {
  const msg = await ctx.reply(label);
  return new ThinkingProgress(ctx, msg.message_id);
}