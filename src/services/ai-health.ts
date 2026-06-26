import { config } from "../config.js";
import { hasSubscriptionAuth } from "./grok-cli.js";
import { groqKeysCount, grokModelsList } from "./model-pool.js";
import { isGroqSttAvailable } from "./groq-stt.js";

export interface AiHealthStatus {
  grok: { ok: boolean; detail: string };
  groq: { ok: boolean; detail: string };
}

async function checkGrokHealth(): Promise<{ ok: boolean; detail: string }> {
  if (config.grokBackend === "subscription" || hasSubscriptionAuth()) {
    return { ok: true, detail: "подписка (grok login)" };
  }

  if (config.grokApiKey) {
    try {
      const resp = await fetch("https://api.x.ai/v1/models", {
        headers: { Authorization: `Bearer ${config.grokApiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (resp.ok) {
        return { ok: true, detail: `API (${config.grokModel})` };
      }
      return { ok: false, detail: `API ошибка ${resp.status}` };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "недоступен";
      return { ok: false, detail: `API: ${msg}` };
    }
  }

  return { ok: false, detail: "не настроен (grok login или GROK_API_KEY)" };
}

async function checkGroqHealth(): Promise<{ ok: boolean; detail: string }> {
  if (!isGroqSttAvailable()) {
    return { ok: false, detail: "нет GROQ_API_KEY" };
  }

  const key = config.groqApiKeys[0];
  try {
    const resp = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (resp.ok) {
      return { ok: true, detail: `Whisper (${groqKeysCount()} ключ.)` };
    }
    return { ok: false, detail: `ошибка ${resp.status}` };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "недоступен";
    return { ok: false, detail: msg };
  }
}

export async function getAiHealthStatus(): Promise<AiHealthStatus> {
  const [grok, groq] = await Promise.all([checkGrokHealth(), checkGroqHealth()]);
  return { grok, groq };
}

export function formatAiHealthStatus(status: AiHealthStatus): string {
  const grokIcon = status.grok.ok ? "✅" : "❌";
  const groqIcon = status.groq.ok ? "✅" : "❌";
  const models = grokModelsList().join(", ");

  return (
    `📡 <b>Статус AI</b>\n\n` +
    `${grokIcon} <b>Grok</b> — ${status.grok.detail}\n` +
    `   Модели: ${models}\n` +
    `   Backend: ${config.grokBackend}\n\n` +
    `${groqIcon} <b>Groq</b> — ${status.groq.detail}\n` +
    `   Только голос (Whisper)`
  );
}