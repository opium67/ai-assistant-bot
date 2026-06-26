import { config } from "../config.js";

export type AiProviderId = "gemini" | "openrouter" | "groq" | "ollama";

const IKEA_VISION_PROMPT =
  "Это фото товара или ценника IKEA. " +
  "Извлеки артикул (8 цифр) и/или название товара. " +
  "Ответь ТОЛЬКО в формате: АРТИКУЛ: 12345678 | НАЗВАНИЕ: BILLY\n" +
  "Если артикула нет — напиши только НАЗВАНИЕ. " +
  "Если это не товар IKEA — ответь: НЕТ ДАННЫХ";

const VOICE_INTENT_SYSTEM = `Ты — парсер голосовых команд для бизнес-ассистента Grandis Group (Беларусь, IKEA).
Верни JSON-массив действий. Типы: task, reminder, note, search_ikea, translate, convert, chat.
Пример: [{"type":"task","text":"купить молоко","due_date":"завтра"}]
Только валидный JSON-массив без markdown.`;

const OPENROUTER_CHAT_MODELS = [
  "google/gemini-2.0-flash-exp:free",
  "meta-llama/llama-3.2-3b-instruct:free",
  "google/gemma-2-9b-it:free",
  "qwen/qwen-2.5-7b-instruct:free",
];

const OPENROUTER_VISION_MODEL = "google/gemini-2.0-flash-exp:free";

export type VoiceAction =
  | { type: "task"; text: string; due_date?: string | null }
  | { type: "reminder"; text: string; when?: string }
  | { type: "note"; text: string }
  | { type: "search_ikea"; query: string }
  | { type: "translate"; text: string; tgt?: string }
  | {
      type: "convert";
      amount: number;
      from_cur: string;
      to_cur: string;
    }
  | { type: "chat"; text: string };

export interface AiCallResult<T> {
  value: T;
  provider: AiProviderId;
  model: string;
}

function providerReady(id: AiProviderId): boolean {
  switch (id) {
    case "gemini":
      return Boolean(config.geminiApiKey);
    case "openrouter":
      return Boolean(config.openrouterApiKey);
    case "groq":
      return Boolean(config.groqApiKey);
    case "ollama":
      return Boolean(config.ollamaBaseUrl);
    default:
      return false;
  }
}

export function listReadyProviders(): AiProviderId[] {
  return config.aiProviderOrder.filter(providerReady);
}

export function isMediaAiAvailable(): boolean {
  return listReadyProviders().length > 0;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("timeout")), ms)
    ),
  ]);
}

// ── Gemini ───────────────────────────────────────────────────────────────────

async function geminiGenerate(parts: unknown[], model = config.geminiModel): Promise<string | null> {
  if (!config.geminiApiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiApiKey}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1500 },
    }),
  });

  if (!resp.ok) return null;

  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return text.trim() || null;
}

async function geminiTranscribe(audio: Buffer): Promise<string | null> {
  const b64 = audio.toString("base64");
  return geminiGenerate([
    { inline_data: { mime_type: "audio/ogg", data: b64 } },
    { text: "Распознай речь на русском языке. Верни только текст транскрипции, без пояснений." },
  ]);
}

async function geminiVision(imageB64: string): Promise<string | null> {
  return geminiGenerate([
    { inline_data: { mime_type: "image/jpeg", data: imageB64 } },
    { text: IKEA_VISION_PROMPT },
  ]);
}

async function geminiChat(system: string, user: string): Promise<string | null> {
  return geminiGenerate([
    { text: `${system}\n\n${user}` },
  ]);
}

// ── OpenRouter ───────────────────────────────────────────────────────────────

async function openrouterChat(
  model: string,
  messages: Array<{ role: string; content: string | unknown[] }>,
  maxTokens = 1500
): Promise<string | null> {
  if (!config.openrouterApiKey) return null;

  const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.openrouterApiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://github.com/ai-assistant-bot",
      "X-Title": "Ai Alex Bot",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: maxTokens,
    }),
  });

  if (!resp.ok) return null;

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? null;
}

async function openrouterVision(imageB64: string): Promise<string | null> {
  return openrouterChat(OPENROUTER_VISION_MODEL, [
    {
      role: "user",
      content: [
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imageB64}` } },
        { type: "text", text: IKEA_VISION_PROMPT },
      ],
    },
  ], 200);
}

// ── Groq ─────────────────────────────────────────────────────────────────────

async function groqTranscribe(audio: Buffer): Promise<string | null> {
  if (!config.groqApiKey) return null;

  const form = new FormData();
  form.append("file", new Blob([audio]), "voice.ogg");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "ru");
  form.append("response_format", "text");

  const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.groqApiKey}` },
    body: form,
  });

  if (!resp.ok) return null;
  return (await resp.text()).trim() || null;
}

async function groqVision(imageB64: string): Promise<string | null> {
  if (!config.groqApiKey) return null;

  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.groqApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "meta-llama/llama-4-scout-17b-16e-instruct",
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imageB64}` } },
            { type: "text", text: IKEA_VISION_PROMPT },
          ],
        },
      ],
      max_tokens: 120,
    }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? null;
}

async function groqChat(system: string, user: string, model = "llama-3.1-8b-instant"): Promise<string | null> {
  if (!config.groqApiKey) return null;

  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.groqApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
      max_tokens: 1500,
    }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? null;
}

// ── Ollama ───────────────────────────────────────────────────────────────────

async function ollamaChat(model: string, prompt: string): Promise<string | null> {
  if (!config.ollamaBaseUrl) return null;

  const resp = await fetch(`${config.ollamaBaseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, stream: false }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { response?: string };
  return data.response?.trim() ?? null;
}

async function ollamaVision(imageB64: string): Promise<string | null> {
  if (!config.ollamaBaseUrl) return null;

  const resp = await fetch(`${config.ollamaBaseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.ollamaVisionModel,
      messages: [
        {
          role: "user",
          content: IKEA_VISION_PROMPT,
          images: [imageB64],
        },
      ],
      stream: false,
    }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { message?: { content?: string } };
  return data.message?.content?.trim() ?? null;
}

// ── Public API with fallback chain ─────────────────────────────────────────

async function tryChain<T>(
  handlers: Array<() => Promise<{ value: T; provider: AiProviderId; model: string } | null>>
): Promise<AiCallResult<T> | null> {
  for (const handler of handlers) {
    try {
      const result = await handler();
      if (result) return result;
    } catch {
      /* next provider */
    }
  }
  return null;
}

export async function transcribeAudio(audio: Buffer): Promise<AiCallResult<string>> {
  const order = listReadyProviders();
  const handlers = order.map((provider) => async () => {
    let text: string | null = null;
    let model = "";

    if (provider === "gemini") {
      text = await geminiTranscribe(audio);
      model = config.geminiModel;
    } else if (provider === "groq") {
      text = await groqTranscribe(audio);
      model = "whisper-large-v3-turbo";
    } else if (provider === "openrouter") {
      // OpenRouter free tier rarely has dedicated STT — skip
      return null;
    } else if (provider === "ollama") {
      return null;
    }

    if (!text) return null;
    return { value: text, provider, model };
  });

  const result = await tryChain(handlers);
  if (!result) {
    throw new Error(
      "Нет доступного STT. Добавь бесплатный ключ:\n" +
        "• GEMINI_API_KEY — aistudio.google.com (рекомендуется)\n" +
        "• или GROQ_API_KEY — console.groq.com"
    );
  }
  return result;
}

export async function analyzeIkeaPhoto(imageB64: string): Promise<AiCallResult<string>> {
  const order = listReadyProviders();
  const handlers = order.flatMap((provider) => {
    const attempts: Array<() => Promise<{ value: string; provider: AiProviderId; model: string } | null>> = [];

    if (provider === "gemini") {
      attempts.push(async () => {
        const text = await geminiVision(imageB64);
        return text ? { value: text, provider, model: config.geminiModel } : null;
      });
    }
    if (provider === "openrouter") {
      attempts.push(async () => {
        const text = await openrouterVision(imageB64);
        return text ? { value: text, provider, model: OPENROUTER_VISION_MODEL } : null;
      });
    }
    if (provider === "groq") {
      attempts.push(async () => {
        const text = await groqVision(imageB64);
        return text
          ? { value: text, provider, model: "meta-llama/llama-4-scout-17b-16e-instruct" }
          : null;
      });
    }
    if (provider === "ollama") {
      attempts.push(async () => {
        const text = await ollamaVision(imageB64);
        return text ? { value: text, provider, model: config.ollamaVisionModel } : null;
      });
    }

    return attempts;
  });

  const result = await tryChain(handlers);
  if (!result) {
    throw new Error(
      "Нет vision AI. Добавь бесплатный ключ GEMINI_API_KEY или OPENROUTER_API_KEY"
    );
  }
  return result;
}

function parseVoiceJson(raw: string, fallback: string): VoiceAction[] {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "");
  try {
    const parsed = JSON.parse(cleaned) as VoiceAction[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [{ type: "chat", text: fallback }];
  } catch {
    return [{ type: "chat", text: fallback }];
  }
}

export async function parseVoiceIntents(text: string): Promise<AiCallResult<VoiceAction[]>> {
  const order = listReadyProviders();

  for (const provider of order) {
    try {
      let raw: string | null = null;
      let model = "";

      if (provider === "gemini") {
        raw = await geminiChat(VOICE_INTENT_SYSTEM, text);
        model = config.geminiModel;
      } else if (provider === "openrouter") {
        for (const m of OPENROUTER_CHAT_MODELS) {
          raw = await openrouterChat(m, [
            { role: "system", content: VOICE_INTENT_SYSTEM },
            { role: "user", content: text },
          ], 1024);
          if (raw) {
            model = m;
            break;
          }
        }
      } else if (provider === "groq") {
        raw = await groqChat(VOICE_INTENT_SYSTEM, text, "llama-3.3-70b-versatile");
        model = "llama-3.3-70b-versatile";
      } else if (provider === "ollama") {
        raw = await ollamaChat(config.ollamaChatModel, `${VOICE_INTENT_SYSTEM}\n\n${text}`);
        model = config.ollamaChatModel;
      }

      if (raw) {
        return {
          value: parseVoiceJson(raw, text),
          provider,
          model,
        };
      }
    } catch {
      /* next */
    }
  }

  return { value: [{ type: "chat", text }], provider: "gemini", model: "fallback" };
}

export async function fastAiReply(
  prompt: string,
  systemContext = ""
): Promise<AiCallResult<string> | null> {
  if (!config.fastAiEnabled) return null;

  const system =
    "Ты Ai Alex — помощник Grandis Group (IKEA Poland → Беларусь). " +
    "Отвечай кратко, по делу, на русском. HTML: <b>жирный</b>.\n" +
    systemContext;

  const order = listReadyProviders();
  const timeoutMs = config.fastAiTimeoutMs;

  for (const provider of order) {
    try {
      if (provider === "openrouter") {
        for (const model of OPENROUTER_CHAT_MODELS) {
          const text = await withTimeout(
            openrouterChat(model, [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ]),
            timeoutMs
          );
          if (text && text.length > 2) {
            return { value: text, provider, model };
          }
        }
      }

      if (provider === "gemini") {
        const text = await withTimeout(geminiChat(system, prompt), timeoutMs);
        if (text && text.length > 2) {
          return { value: text, provider, model: config.geminiModel };
        }
      }

      if (provider === "groq") {
        const text = await withTimeout(
          groqChat(system, prompt, "llama-3.1-8b-instant"),
          timeoutMs
        );
        if (text && text.length > 2) {
          return { value: text, provider, model: "llama-3.1-8b-instant" };
        }
      }

      if (provider === "ollama") {
        const text = await withTimeout(
          ollamaChat(config.ollamaChatModel, `${system}\n\n${prompt}`),
          timeoutMs
        );
        if (text && text.length > 2) {
          return { value: text, provider, model: config.ollamaChatModel };
        }
      }
    } catch {
      /* try next */
    }
  }

  return null;
}

/** Запасные модели когда Grok упёрся в лимит (не для голоса). */
export async function overflowAiReply(
  prompt: string,
  systemContext = ""
): Promise<AiCallResult<string> | null> {
  const system =
    "Ты Ai Alex — помощник Grandis Group. Отвечай кратко на русском.\n" +
    systemContext;

  const allowed = new Set(config.grokOverflowProviders);
  const order = config.aiProviderOrder.filter(
    (p) => allowed.has(p as (typeof config.grokOverflowProviders)[number]) && providerReady(p)
  );

  for (const provider of order) {
    try {
      if (provider === "openrouter") {
        for (const model of OPENROUTER_CHAT_MODELS) {
          const text = await openrouterChat(model, [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ]);
          if (text && text.length > 2) {
            return { value: text, provider, model };
          }
        }
      }
      if (provider === "gemini") {
        const text = await geminiChat(system, prompt);
        if (text && text.length > 2) {
          return { value: text, provider, model: config.geminiModel };
        }
      }
      if (provider === "groq") {
        const text = await groqChat(system, prompt, "llama-3.1-8b-instant");
        if (text && text.length > 2) {
          return { value: text, provider, model: "llama-3.1-8b-instant" };
        }
      }
    } catch {
      /* next */
    }
  }

  return null;
}

export function formatProviderStatus(): string {
  const ready = listReadyProviders();
  if (ready.length === 0) {
    return "⚠️ Нет free AI ключей — голос/фото/быстрые ответы недоступны";
  }
  return `🤖 Free AI: ${ready.join(" → ")}`;
}