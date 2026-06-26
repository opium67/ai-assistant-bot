import { config } from "../config.js";

let groqKeyIndex = 0;
let grokModelIndex = 0;

export function nextGroqApiKey(): string {
  const keys = config.groqApiKeys;
  if (keys.length === 0) return "";
  const key = keys[groqKeyIndex % keys.length];
  groqKeyIndex += 1;
  return key;
}

export function nextGrokModel(): string {
  const models = config.grokModels;
  if (models.length === 0) return config.grokModel;
  const model = models[grokModelIndex % models.length];
  grokModelIndex += 1;
  return model;
}

export function grokModelsList(): string[] {
  return config.grokModels.length > 0 ? config.grokModels : [config.grokModel];
}

export function groqKeysCount(): number {
  return config.groqApiKeys.length;
}

export function grokModelsCount(): number {
  return grokModelsList().length;
}

export function isRateLimitError(message: string): boolean {
  return /429|rate.?limit|too many requests|quota|capacity/i.test(message);
}

export function formatModelPoolStatus(): string {
  const parts = [
    `Grok модели (${grokModelsCount()}): ${grokModelsList().join(", ")}`,
    `Groq ключи (${groqKeysCount()}): только голос`,
  ];
  if (config.grokOverflowProviders.length > 0) {
    parts.push(`Запас при лимите: ${config.grokOverflowProviders.join(", ")}`);
  }
  return parts.join("\n");
}