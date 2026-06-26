import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const logPath = path.join(config.projectDir, "data", "bot-crash.log");

export function logCrash(message: string, error?: unknown): void {
  const dataDir = path.dirname(logPath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const detail =
    error instanceof Error ? error.stack ?? error.message : error ? String(error) : "";
  const line = `[${new Date().toISOString()}] ${message}${detail ? `\n${detail}` : ""}\n`;
  fs.appendFileSync(logPath, line);
  console.error(message, error ?? "");
}