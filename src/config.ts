import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MASTER_SYSTEM_PROMPT } from "./data/builtin-knowledge.js";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required env variable: ${name}`);
  }
  return value;
}

function loadGrokApiKey(): string {
  const value =
    process.env.GROK_API_KEY?.trim() ??
    process.env.XAI_API_KEY?.trim() ??
    "";
  if (!value.startsWith("xai-")) {
    return "";
  }
  return value;
}

type GrokBackend = "api" | "subscription" | "auto";

function loadGrokBackend(apiKey: string): GrokBackend {
  const mode = process.env.GROK_BACKEND?.trim().toLowerCase();
  if (mode === "api" || mode === "subscription" || mode === "auto") {
    return mode;
  }
  if (apiKey) return "api";
  const authPath = path.join(os.homedir(), ".grok", "auth.json");
  if (fs.existsSync(authPath)) return "subscription";
  return "api";
}

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const grokApiKey = loadGrokApiKey();
const grokBackend = loadGrokBackend(grokApiKey);

if (grokBackend === "subscription") {
  console.log("Grok: режим подписки (grok login), API-кредиты не нужны");
} else if (!grokApiKey) {
  console.warn("GROK_API_KEY не задан. Выполните: grok login или добавьте xai-ключ");
}

function loadApiKeyList(single: string, multiEnv?: string): string[] {
  const keys = new Set<string>();
  if (single.trim()) keys.add(single.trim());
  if (multiEnv?.trim()) {
    for (const part of multiEnv.split(/[,;\s]+/)) {
      const k = part.trim();
      if (k) keys.add(k);
    }
  }
  return [...keys];
}

function loadStringList(primary: string, listEnv?: string, fallback = ""): string[] {
  const raw = listEnv?.trim() || primary.trim() || fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadGroupTriggerWords(): string[] {
  const raw = process.env.GROUP_TRIGGER_WORDS?.trim() || "бот,помощь,задача,алекс";
  return raw
    .split(",")
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
}

export const config = {
  telegramToken: requireEnv("TELEGRAM_BOT_TOKEN"),
  grokApiKey,
  grokBackend,
  groupTriggerWords: loadGroupTriggerWords(),
  grokModel: process.env.GROK_MODEL?.trim() || "grok-3-mini",
  /** Несколько моделей Grok через запятую — ротация при лимитах */
  grokModels: loadStringList(
    process.env.GROK_MODEL?.trim() || "grok-3-mini",
    process.env.GROK_MODELS,
    "grok-3-mini,grok-3"
  ),
  grokCliModel: process.env.GROK_CLI_MODEL?.trim() || "",
  grokCliModels: loadStringList(
    process.env.GROK_CLI_MODEL?.trim() || "",
    process.env.GROK_CLI_MODELS
  ),
  timezone: process.env.TZ?.trim() || "Europe/Moscow",
  grokApiUrl: "https://api.x.ai/v1/chat/completions",
  maxHistoryMessages: 20,
  projectDir,
  systemPrompt: MASTER_SYSTEM_PROMPT,
  morningBriefingEnabled: process.env.MORNING_BRIEFING?.trim() !== "0",
  /** ПК включается ~8:50–9:00 в будни */
  morningBriefingHourStart: Number(process.env.MORNING_HOUR_START?.trim() || "8"),
  morningBriefingHourEnd: Number(process.env.MORNING_HOUR_END?.trim() || "11"),
  /** Резервный cron пн–пт 9:10, если старт ПК затянулся */
  morningBriefingCronMinute: Number(process.env.MORNING_CRON_MINUTE?.trim() || "10"),
  morningBriefingCronHour: Number(process.env.MORNING_CRON_HOUR?.trim() || "9"),
  /** В группе не отвечать — всё в личку (кроме пингов). GROUP_DM_ONLY=0 чтобы отключить */
  groupDmOnly: process.env.GROUP_DM_ONLY?.trim() !== "0",
  /** «пора домой» / «я домой» — выключить ПК (Windows). SHUTDOWN_PC=0 чтобы отключить */
  shutdownPcEnabled: process.env.SHUTDOWN_PC?.trim() !== "0",
  shutdownPcDelaySec: Number(process.env.SHUTDOWN_PC_DELAY?.trim() || "90"),
  /** Умный поиск: Grok + интернет, если не уверен (SMART_WEB=0 отключить) */
  smartWebEnabled: process.env.SMART_WEB?.trim() !== "0",
  /** Groq — только голос; можно несколько ключей через запятую */
  groqApiKeys: loadApiKeyList(
    process.env.GROQ_API_KEY?.trim() ?? "",
    process.env.GROQ_API_KEYS
  ),
  groqApiKey: loadApiKeyList(
    process.env.GROQ_API_KEY?.trim() ?? "",
    process.env.GROQ_API_KEYS
  )[0] ?? "",
  /** Google Gemini — бесплатный ключ: aistudio.google.com */
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash",
  /** OpenRouter — бесплатные модели: openrouter.ai */
  openrouterApiKey: process.env.OPENROUTER_API_KEY?.trim() ?? "",
  /** Ollama локально — без ключа */
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL?.trim() ?? "",
  ollamaChatModel: process.env.OLLAMA_CHAT_MODEL?.trim() || "llama3.2",
  ollamaVisionModel: process.env.OLLAMA_VISION_MODEL?.trim() || "llava",
  /** Порядок free AI: gemini,openrouter,groq,ollama */
  aiProviderOrder: (process.env.FREE_AI_PROVIDERS?.trim() || "gemini,openrouter,groq,ollama")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => ["gemini", "openrouter", "groq", "ollama"].includes(s)) as Array<
    "gemini" | "openrouter" | "groq" | "ollama"
  >,
  /** Быстрые ответы через free AI до Grok (FAST_AI=1 вкл, по умолчанию выкл — всё через Grok) */
  fastAiEnabled: process.env.FAST_AI?.trim() === "1",
  grokVisionModel: process.env.GROK_VISION_MODEL?.trim() || "grok-2-vision-1212",
  fastAiTimeoutMs: Number(process.env.FAST_AI_TIMEOUT_MS?.trim() || "8000"),
  ownerId: Number(process.env.OWNER_ID?.trim() || "0") || null,
  /** Запасные провайдеры если Grok упёрся в лимит (gemini,openrouter) */
  grokOverflowProviders: (process.env.GROK_OVERFLOW?.trim() || "gemini,openrouter")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => ["gemini", "openrouter", "groq"].includes(s)) as Array<
    "gemini" | "openrouter" | "groq"
  >,
  watchdogIntervalMin: Number(process.env.WATCHDOG_INTERVAL_MIN?.trim() || "15"),
} as const;