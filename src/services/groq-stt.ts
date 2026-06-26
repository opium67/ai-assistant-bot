import { config } from "../config.js";
import { isRateLimitError } from "./model-pool.js";

let keyCursor = 0;

const WHISPER_MODELS = [
  "whisper-large-v3-turbo",
  "whisper-large-v3",
  "distil-whisper-large-v3-en",
] as const;

/** Groq используется ТОЛЬКО для распознавания голоса (Whisper). */
export function isGroqSttAvailable(): boolean {
  return config.groqApiKeys.length > 0;
}

async function transcribeWithModel(
  audio: Buffer,
  apiKey: string,
  model: string
): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([audio]), "voice.ogg");
  form.append("model", model);
  form.append("language", "ru");
  form.append("response_format", "text");

  const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Whisper (${model}): ${err.slice(0, 200)}`);
  }

  const text = (await resp.text()).trim();
  if (!text) throw new Error("Не удалось распознать речь");
  return text;
}

async function transcribeWithKey(audio: Buffer, apiKey: string): Promise<string> {
  let lastError = "Не удалось распознать речь";

  for (const model of WHISPER_MODELS) {
    try {
      return await transcribeWithModel(audio, apiKey, model);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (!isRateLimitError(lastError)) continue;
      throw error;
    }
  }

  throw new Error(lastError);
}

/** Ротация ключей Groq — больше лимитов на голос. */
export async function transcribeVoice(audio: Buffer): Promise<string> {
  const keys = config.groqApiKeys;
  if (keys.length === 0) {
    throw new Error(
      "Для голоса нужен GROQ_API_KEY (Whisper).\nПолучить: https://console.groq.com"
    );
  }

  let lastError = "Groq STT недоступен";

  for (let attempt = 0; attempt < keys.length; attempt++) {
    const key = keys[(keyCursor + attempt) % keys.length];
    try {
      const text = await transcribeWithKey(audio, key);
      keyCursor = (keyCursor + attempt + 1) % keys.length;
      return text;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (!isRateLimitError(lastError)) throw error;
    }
  }

  throw new Error(`${lastError}\nВсе Groq-ключи исчерпали лимит. Подожди минуту.`);
}