import { db } from "../db/database.js";
import { config } from "../config.js";
import type { Task } from "../types/index.js";

function todayKey(timezone: string = config.timezone): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: timezone });
}

function tomorrowKey(timezone: string = config.timezone): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA", { timeZone: timezone });
}

export function parseDueDate(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const t = raw.trim().toLowerCase();

  if (t === "сегодня") return todayKey();
  if (t === "завтра") return tomorrowKey();
  if (t === "послезавтра") {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toLocaleDateString("en-CA", { timeZone: config.timezone });
  }

  const dm = t.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/);
  if (dm) {
    const year = dm[3]
      ? dm[3].length === 2
        ? `20${dm[3]}`
        : dm[3]
      : String(new Date().getFullYear());
    return `${year}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  }

  return null;
}

export function addTask(
  userId: number,
  text: string,
  dueDate: string | null = null
): Task {
  const result = db
    .prepare(`INSERT INTO tasks (user_id, text, due_date) VALUES (?, ?, ?)`)
    .run(userId, text.trim(), dueDate);

  return getTaskById(Number(result.lastInsertRowid as number | bigint))!;
}

export function getOpenTasks(userId: number): Task[] {
  return db
    .prepare(
      `SELECT id, user_id, text, done, due_date, created_at FROM tasks
       WHERE user_id = ? AND done = 0
       ORDER BY due_date IS NULL, due_date ASC, id ASC`
    )
    .all(userId) as unknown as Task[];
}

export function getAllTasks(userId: number): Task[] {
  return db
    .prepare(
      `SELECT id, user_id, text, done, due_date, created_at FROM tasks
       WHERE user_id = ?
       ORDER BY done ASC, id DESC
       LIMIT 50`
    )
    .all(userId) as unknown as Task[];
}

export function getTasksDueOn(userId: number, dateKey: string): Task[] {
  return db
    .prepare(
      `SELECT id, user_id, text, done, due_date, created_at FROM tasks
       WHERE user_id = ? AND done = 0 AND due_date = ?
       ORDER BY id ASC`
    )
    .all(userId, dateKey) as unknown as Task[];
}

export function getTasksDueToday(userId: number, timezone?: string): Task[] {
  return getTasksDueOn(userId, todayKey(timezone));
}

export function getTasksDueTomorrow(userId: number, timezone?: string): Task[] {
  return getTasksDueOn(userId, tomorrowKey(timezone));
}

export function completeTask(userId: number, taskId: number): boolean {
  const result = db
    .prepare(`UPDATE tasks SET done = 1 WHERE id = ? AND user_id = ? AND done = 0`)
    .run(taskId, userId);
  return Number(result.changes) > 0;
}

export function deleteTask(userId: number, taskId: number): boolean {
  const result = db
    .prepare(`DELETE FROM tasks WHERE id = ? AND user_id = ?`)
    .run(taskId, userId);
  return Number(result.changes) > 0;
}

export function getOpenTaskById(userId: number, taskId: number): Task | undefined {
  return db
    .prepare(
      `SELECT id, user_id, text, done, due_date, created_at FROM tasks
       WHERE id = ? AND user_id = ? AND done = 0`
    )
    .get(taskId, userId) as unknown as Task | undefined;
}

function normalizeTaskQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

export function findOpenTasksByQuery(userId: number, query: string): Task[] {
  const q = normalizeTaskQuery(query);
  if (!q) return [];

  const open = getOpenTasks(userId);
  const byInclude = open.filter((task) => normalizeTaskQuery(task.text).includes(q));
  if (byInclude.length > 0) return byInclude;

  const words = q.split(/\s+/).filter((word) => word.length >= 3);
  if (words.length === 0) return [];

  return open.filter((task) => {
    const text = normalizeTaskQuery(task.text);
    return words.every((word) => text.includes(word));
  });
}

export type TaskDeleteResult =
  | { ok: true; task: Task }
  | { ok: false; error: "not_found"; hint: string }
  | { ok: false; error: "ambiguous"; tasks: Task[]; query: string };

export function resolveOpenTaskForDelete(
  userId: number,
  opts: { id?: number; query?: string }
): TaskDeleteResult {
  if (opts.id) {
    const task = getOpenTaskById(userId, opts.id);
    if (task) return { ok: true, task };
    return { ok: false, error: "not_found", hint: `Задача #${opts.id} не найдена` };
  }

  const query = opts.query?.trim();
  if (!query) {
    return {
      ok: false,
      error: "not_found",
      hint: "Укажи номер или название: «удали задачу 3» / «удали задачу купить молоко»",
    };
  }

  const matches = findOpenTasksByQuery(userId, query);
  if (matches.length === 1) return { ok: true, task: matches[0] };
  if (matches.length === 0) {
    return { ok: false, error: "not_found", hint: `Задача «${query}» не найдена` };
  }

  return { ok: false, error: "ambiguous", tasks: matches, query };
}

export function deleteTaskByTarget(
  userId: number,
  opts: { id?: number; query?: string }
): TaskDeleteResult {
  const resolved = resolveOpenTaskForDelete(userId, opts);
  if (!resolved.ok) return resolved;
  deleteTask(userId, resolved.task.id);
  return resolved;
}

export type TaskCompleteResult =
  | { ok: true; task: Task }
  | { ok: false; error: "not_found"; hint: string }
  | { ok: false; error: "ambiguous"; tasks: Task[]; query: string };

export function resolveOpenTaskForComplete(
  userId: number,
  opts: { id?: number; query?: string }
): TaskCompleteResult {
  return resolveOpenTaskForDelete(userId, opts);
}

export function completeTaskByTarget(
  userId: number,
  opts: { id?: number; query?: string }
): TaskCompleteResult {
  const resolved = resolveOpenTaskForComplete(userId, opts);
  if (!resolved.ok) return resolved;
  completeTask(userId, resolved.task.id);
  return resolved;
}

export function formatTaskCompleteReply(result: TaskCompleteResult): string {
  if (result.ok) {
    return `✅ Задача #${result.task.id} выполнена:\n${result.task.text}`;
  }
  if (result.error === "ambiguous") {
    return (
      `Найдено несколько задач по «${result.query}»:\n\n` +
      `${formatTasksList(result.tasks)}\n\n` +
      `Уточни номер: «готово задача 3»`
    );
  }
  return result.hint;
}

export function formatTaskDeleteReply(result: TaskDeleteResult): string {
  if (result.ok) {
    return `🗑 Задача #${result.task.id} удалена:\n${result.task.text}`;
  }
  if (result.error === "ambiguous") {
    return (
      `Найдено несколько задач по «${result.query}»:\n\n` +
      `${formatTasksList(result.tasks)}\n\n` +
      `Уточни номер: «удали задачу 3»`
    );
  }
  return result.hint;
}

function getTaskById(id: number): Task | undefined {
  return db
    .prepare(`SELECT id, user_id, text, done, due_date, created_at FROM tasks WHERE id = ?`)
    .get(id) as unknown as Task | undefined;
}

function formatDue(due: string | null): string {
  if (!due) return "";
  const [, m, d] = due.split("-");
  return ` 📅 ${d}.${m}`;
}

export function formatTasksList(tasks: Task[]): string {
  if (tasks.length === 0) {
    return "Список задач пуст.";
  }

  return tasks
    .map(
      (task) =>
        `${task.done ? "✅" : "⬜"} #${task.id} — ${task.text}${formatDue(task.due_date)}`
    )
    .join("\n");
}

export function formatDueTasksBlock(
  label: string,
  tasks: Task[]
): string | null {
  if (tasks.length === 0) return null;
  return `${label}:\n${formatTasksList(tasks)}`;
}