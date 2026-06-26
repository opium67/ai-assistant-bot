import { config } from "../config.js";
import { MASTER_SYSTEM_PROMPT } from "../data/builtin-knowledge.js";
import type { ChatMessage, GrokResponseMessage } from "../types/index.js";
import * as tasks from "./tasks.js";
import * as reminders from "./reminders.js";
import * as memory from "./memory.js";
import * as learning from "./learning.js";
import * as grokCli from "./grok-cli.js";
import { grokModelsList, isRateLimitError } from "./model-pool.js";

const SYSTEM_PROMPT = MASTER_SYSTEM_PROMPT + `

Дополнительно (API-режим): для задач и напоминаний используй инструменты. Если просят "запомни" — remember_fact.`;

const TOOLS = [
  {
    type: "function",
    function: {
      name: "add_task",
      description: "Добавить задачу в todo-лист пользователя",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "Текст задачи" },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "complete_task",
      description: "Отметить задачу как выполненную по номеру",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "number", description: "Номер задачи" },
        },
        required: ["task_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_tasks",
      description: "Показать открытые задачи пользователя",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "add_reminder",
      description: "Создать напоминание на указанное время",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "Текст напоминания" },
          datetime_iso: {
            type: "string",
            description: "Дата и время в ISO 8601, например 2026-06-25T15:00:00",
          },
        },
        required: ["text", "datetime_iso"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_reminders",
      description: "Показать предстоящие напоминания",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "remember_fact",
      description: "Сохранить факт о пользователе в долгую память",
      parameters: {
        type: "object",
        properties: {
          fact: { type: "string", description: "Факт для запоминания" },
        },
        required: ["fact"],
      },
    },
  },
];

interface GrokApiResponse {
  choices: Array<{
    message: GrokResponseMessage;
    finish_reason: string;
  }>;
}

function ensureGrokApiKey(): void {
  if (!config.grokApiKey) {
    throw new Error(
      "GROK_API_KEY не настроен. Откройте .env и вставьте ключ xai-... с https://console.x.ai/"
    );
  }
}

export interface ChatOptions {
  webContext?: string;
  allowGrokWeb?: boolean;
}

/** Простой запрос без tools — для JSON-парсинга и служебных задач. */
export async function chatSimple(
  userId: number,
  system: string,
  userMessage: string
): Promise<string> {
  if (
    config.grokBackend === "subscription" ||
    (config.grokBackend === "auto" && !config.grokApiKey)
  ) {
    return grokCli.chatSimpleViaSubscription(system, userMessage);
  }

  ensureGrokApiKey();

  for (const model of grokModelsList()) {
    const res = await fetch(config.grokApiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.grokApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userMessage },
        ],
        temperature: 0.1,
        max_tokens: 1024,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as GrokApiResponse;
      const content = data.choices[0]?.message.content?.trim();
      if (content) return content;
    }
  }

  throw new Error("Grok chatSimple: все модели недоступны");
}

export async function chat(
  userId: number,
  userMessage: string,
  history: ChatMessage[],
  memoryContext: string,
  options: ChatOptions = {}
): Promise<string> {
  const webBlock = options.webContext
    ? `\n\nДанные из интернета:\n${options.webContext}\n`
    : "";

  if (options.allowGrokWeb) {
    if (config.grokBackend === "subscription" || (config.grokBackend === "auto" && !config.grokApiKey)) {
      return grokCli.chatViaSubscriptionWithWeb(
        userMessage,
        memoryContext,
        options.webContext
      );
    }
  }

  if (config.grokBackend === "subscription") {
    return grokCli.chatViaSubscription(userMessage, history, memoryContext, options.webContext);
  }

  if (config.grokBackend === "auto" && !config.grokApiKey) {
    return grokCli.chatViaSubscription(userMessage, history, memoryContext, options.webContext);
  }

  ensureGrokApiKey();
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM_PROMPT + memoryContext + webBlock },
    ...history,
    { role: "user", content: userMessage },
  ];

  let response = await callGrok(messages);
  let guard = 0;

  while (response.choices[0]?.message.tool_calls?.length && guard < 5) {
    guard++;
    const assistantMessage = response.choices[0].message;
    messages.push({
      role: "assistant",
      content: assistantMessage.content ?? "",
      tool_calls: assistantMessage.tool_calls,
    });

    for (const toolCall of assistantMessage.tool_calls ?? []) {
      const toolResult = executeTool(userId, toolCall.function.name, toolCall.function.arguments);
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: toolCall.function.name,
        content: toolResult,
      });
    }

    response = await callGrok(messages);
  }

  const content = response.choices[0]?.message.content?.trim();
  if (!content) {
    throw new Error("Grok returned empty response");
  }

  return content;
}

async function callGrok(messages: ChatMessage[]): Promise<GrokApiResponse> {
  const apiMessages = messages.map((msg) => {
    if (msg.role === "tool") {
      return {
        role: "tool",
        tool_call_id: msg.tool_call_id,
        name: msg.name,
        content: msg.content,
      };
    }
    if (msg.role === "assistant" && msg.tool_calls?.length) {
      return {
        role: "assistant",
        content: msg.content,
        tool_calls: msg.tool_calls,
      };
    }
    return { role: msg.role, content: msg.content };
  });

  const models = grokModelsList();
  let lastError = "Grok API недоступен";

  for (const model of models) {
    const res = await fetch(config.grokApiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.grokApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: apiMessages,
        tools: TOOLS,
        tool_choice: "auto",
        temperature: 0.7,
      }),
    });

    if (res.ok) {
      return (await res.json()) as GrokApiResponse;
    }

    const errorText = await res.text();
    lastError = `Grok API error ${res.status}: ${errorText}`;
    if (!isRateLimitError(errorText) && res.status !== 503) {
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}

function executeTool(userId: number, name: string, argsJson: string): string {
  try {
    const args = JSON.parse(argsJson) as Record<string, unknown>;

    switch (name) {
      case "add_task": {
        const text = String(args.text ?? "").trim();
        if (!text) return "Ошибка: пустой текст задачи";
        const task = tasks.addTask(userId, text);
        return `Задача #${task.id} добавлена: ${task.text}`;
      }
      case "complete_task": {
        const taskId = Number(args.task_id);
        const ok = tasks.completeTask(userId, taskId);
        return ok ? `Задача #${taskId} выполнена` : `Задача #${taskId} не найдена`;
      }
      case "list_tasks": {
        const openTasks = tasks.getOpenTasks(userId);
        return tasks.formatTasksList(openTasks);
      }
      case "add_reminder": {
        const text = String(args.text ?? "").trim();
        const iso = String(args.datetime_iso ?? "").trim();
        const date = new Date(iso);
        if (!text || Number.isNaN(date.getTime())) {
          return "Ошибка: неверные параметры напоминания";
        }
        const reminder = reminders.addReminder(userId, text, date);
        const when = date.toLocaleString("ru-RU", { timeZone: config.timezone });
        return `Напоминание #${reminder.id} создано на ${when}: ${reminder.text}`;
      }
      case "list_reminders": {
        const upcoming = reminders.getUpcomingReminders(userId);
        return reminders.formatRemindersList(upcoming, config.timezone);
      }
      case "remember_fact": {
        const fact = String(args.fact ?? "").trim();
        if (!fact) return "Ошибка: пустой факт";
        const item = learning.addKnowledge(userId, fact, { category: "fact" });
        memory.saveUserFact(userId, fact);
        return `Запомнил #${item.id}: ${fact}`;
      }
      default:
        return `Неизвестный инструмент: ${name}`;
    }
  } catch (error) {
    return `Ошибка инструмента: ${error instanceof Error ? error.message : "unknown"}`;
  }
}