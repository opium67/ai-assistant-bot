import fs from "node:fs";
import path from "node:path";

import { config } from "../config.js";
import type { VoiceAction } from "./voice-intent.js";

const LOG_PATH = path.join(config.projectDir, "data", "voice-debug.log");

export function logVoicePipeline(
  userId: number,
  payload: {
    transcript: string;
    actions: VoiceAction[];
    results: string[];
  }
): void {
  try {
    const dir = path.dirname(LOG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const line = JSON.stringify({
      ts: new Date().toISOString(),
      userId,
      transcript: payload.transcript,
      actions: payload.actions,
      results: payload.results,
    });

    fs.appendFileSync(LOG_PATH, `${line}\n`);
  } catch {
    // Внутренний лог — не мешаем пользователю при сбое записи.
  }
}