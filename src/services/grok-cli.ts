import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ChatMessage } from "../types/index.js";
import { config } from "../config.js";
import { sanitizeAssistantReply } from "../utils/reply-format.js";

export function hasSubscriptionAuth(): boolean {
  const authPath = path.join(os.homedir(), ".grok", "auth.json");
  return fs.existsSync(authPath);
}

function buildPrompt(
  userMessage: string,
  history: ChatMessage[],
  memoryContext: string,
  webContext?: string
): string {
  const historyText = history
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => `${m.role === "user" ? "Пользователь" : "Ассистент"}: ${m.content}`)
    .join("\n");

  const webBlock = webContext
    ? `\n\nДанные из интернета (используй для ответа, укажи если данные спорные):\n${webContext}\n`
    : "";

  return `${config.systemPrompt}${memoryContext}${webBlock}

${historyText ? `История:\n${historyText}\n\n` : ""}Пользователь: ${userMessage}

Ответь как ассистент. Дай готовый полезный ответ — не отправляй пользователя к командам, если он уже описал задачу или напоминание. Не добавляй ссылки и URL в ответ — только текст.${webContext ? " Опирайся на данные из интернета выше — не пиши «сейчас поищу», поиск уже выполнен." : " Не пиши «сейчас поищу в интернете» — либо ответь из памяти, либо честно скажи что не знаешь."}`;
}

function runGrokCli(
  prompt: string,
  options: { maxTurns: number; allowWeb: boolean; allowRead?: boolean }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.XAI_API_KEY;
    delete env.GROK_API_KEY;

    const args = [
      "-p",
      prompt,
      "--output-format",
      "plain",
      "--max-turns",
      String(options.maxTurns),
    ];

    const blocked = ["Bash", "Write", "Edit", "Search", "Task", "SpawnSubagent"];
    if (!options.allowRead) blocked.push("Read");
    if (!options.allowWeb) blocked.push("WebSearch", "WebFetch");
    args.push("--disallowed-tools", blocked.join(","));

    if (config.grokCliModel) {
      args.push("-m", config.grokCliModel);
    }

    const child = spawn("grok", args, {
      env,
      cwd: config.projectDir,
      shell: false,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      reject(new Error(`Grok CLI не найден. Установите: grok login (${error.message})`));
    });

    child.on("close", (code) => {
      const reply = cleanCliOutput(stdout);
      if (reply) {
        resolve(reply);
        return;
      }
      reject(
        new Error(
          code === 0
            ? "Grok CLI вернул пустой ответ"
            : `Grok CLI ошибка: ${stderr.trim() || `код ${code}`}`
        )
      );
    });
  });
}

export async function chatViaSubscription(
  userMessage: string,
  history: ChatMessage[],
  memoryContext: string,
  webContext?: string
): Promise<string> {
  if (!hasSubscriptionAuth()) {
    throw new Error(
      "Нет входа в Grok. Выполните в терминале: grok login"
    );
  }

  const prompt = buildPrompt(userMessage, history, memoryContext, webContext);
  return runGrokCli(prompt, { maxTurns: 1, allowWeb: false });
}

export async function chatViaSubscriptionWithWeb(
  userMessage: string,
  memoryContext: string,
  webContext?: string
): Promise<string> {
  if (!hasSubscriptionAuth()) {
    throw new Error(
      "Нет входа в Grok. Выполните в терминале: grok login"
    );
  }

  const webBlock = webContext
    ? `\n\nУже найдено локально:\n${webContext}\n`
    : "";

  const prompt = `${config.systemPrompt}${memoryContext}${webBlock}

Пользователь: ${userMessage}

Задача: ОБЯЗАТЕЛЬНО найди актуальную информацию в интернете (WebSearch/WebFetch), затем дай краткий точный ответ на русском. Не пиши «сейчас ищу» — сразу ищи и отвечай. Если данных нет — честно скажи. Не выдумывай. Ты — главный интеллект бота: если запрос непонятен, разберись сам и дай готовый ответ.`;

  return runGrokCli(prompt, { maxTurns: 5, allowWeb: true });
}

export async function analyzeImageViaSubscription(
  imagePath: string,
  instruction: string
): Promise<string> {
  if (!hasSubscriptionAuth()) {
    throw new Error("Нет входа в Grok. Выполните: grok login");
  }

  const prompt = `${instruction}

Прочитай изображение по пути (инструмент Read): ${imagePath}
Верни только артикул/название в указанном формате.`;

  return runGrokCli(prompt, { maxTurns: 3, allowWeb: false, allowRead: true });
}

export async function chatSimpleViaSubscription(
  system: string,
  user: string
): Promise<string> {
  if (!hasSubscriptionAuth()) {
    throw new Error("Нет входа в Grok. Выполните: grok login");
  }

  const prompt = `${system}\n\nТекст пользователя:\n${user}`;
  return runGrokCli(prompt, { maxTurns: 1, allowWeb: false });
}

function cleanCliOutput(raw: string): string {
  const cleaned = raw
    .split("\n")
    .filter((line) => !line.includes("ERROR git_cli"))
    .join("\n")
    .trim();
  return sanitizeAssistantReply(cleaned);
}