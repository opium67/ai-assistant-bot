import { db } from "../db/database.js";
import * as tasks from "./tasks.js";
import * as notes from "./notes.js";

export interface TaskStats {
  total: number;
  open: number;
  done: number;
  dueToday: number;
  dueTomorrow: number;
}

export function getTaskStats(userId: number, timezone: string): TaskStats {
  const all = tasks.getAllTasks(userId);
  const open = all.filter((t) => !t.done);
  const done = all.filter((t) => t.done);
  const today = todayKey(timezone);
  const tomorrow = tomorrowKey(timezone);

  const dueToday = open.filter((t) => t.due_date === today).length;
  const dueTomorrow = open.filter((t) => t.due_date === tomorrow).length;

  return {
    total: all.length,
    open: open.length,
    done: done.length,
    dueToday,
    dueTomorrow,
  };
}

function todayKey(timezone: string): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: timezone });
}

function tomorrowKey(timezone: string): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA", { timeZone: timezone });
}

export function formatStats(userId: number, timezone: string): string {
  const s = getTaskStats(userId, timezone);
  const noteCount = notes.listNotes(userId).length;
  const watchCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM ikea_watchlist WHERE user_id = ?`)
      .get(userId) as { c: number }
  ).c;

  return (
    `📊 <b>Статистика</b>\n\n` +
    `📋 Задачи: ${s.open} открытых / ${s.done} выполнено (всего ${s.total})\n` +
    `📅 Дедлайны: сегодня ${s.dueToday}, завтра ${s.dueTomorrow}\n` +
    `📝 Заметок: ${noteCount}\n` +
    `👁 IKEA watchlist: ${watchCount}`
  );
}

export function findAcrossData(userId: number, query: string): string {
  const q = query.trim().toLowerCase();
  if (!q) return "Укажи текст для поиска: /find BILLY";

  const taskHits = tasks
    .getAllTasks(userId)
    .filter((t) => t.text.toLowerCase().includes(q))
    .slice(0, 10);

  const noteHits = notes
    .listNotes(userId)
    .filter((n) => n.text.toLowerCase().includes(q))
    .slice(0, 10);

  const lines: string[] = [`🔍 Поиск «${query}»\n`];

  if (taskHits.length > 0) {
    lines.push("📋 Задачи:");
    for (const t of taskHits) {
      lines.push(`${t.done ? "✅" : "⬜"} #${t.id} ${t.text}`);
    }
  }

  if (noteHits.length > 0) {
    lines.push("", "📝 Заметки:");
    for (const n of noteHits) {
      lines.push(`#${n.id} ${n.text.slice(0, 120)}`);
    }
  }

  if (taskHits.length === 0 && noteHits.length === 0) {
    return `🔍 По запросу «${query}» ничего не найдено.`;
  }

  return lines.join("\n");
}

export async function buildExportXlsx(userId: number): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ai Alex Bot";
  wb.created = new Date();

  const wsTasks = wb.addWorksheet("Задачи");
  wsTasks.columns = [
    { header: "ID", key: "id", width: 8 },
    { header: "Статус", key: "status", width: 12 },
    { header: "Текст", key: "text", width: 50 },
    { header: "Дедлайн", key: "due", width: 14 },
    { header: "Создана", key: "created", width: 20 },
  ];
  for (const t of tasks.getAllTasks(userId)) {
    wsTasks.addRow({
      id: t.id,
      status: t.done ? "Выполнена" : "Открыта",
      text: t.text,
      due: t.due_date ?? "",
      created: t.created_at,
    });
  }
  wsTasks.getRow(1).font = { bold: true };

  const wsNotes = wb.addWorksheet("Заметки");
  wsNotes.columns = [
    { header: "ID", key: "id", width: 8 },
    { header: "Текст", key: "text", width: 60 },
    { header: "Создана", key: "created", width: 20 },
  ];
  for (const n of notes.listNotes(userId)) {
    wsNotes.addRow({ id: n.id, text: n.text, created: n.created_at });
  }
  wsNotes.getRow(1).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function buildExportCsv(userId: number): string {
  const taskList = tasks.getAllTasks(userId);
  const noteList = notes.listNotes(userId);
  const lines: string[] = [];

  lines.push("=== ЗАДАЧИ ===");
  lines.push("id;status;text;due_date;created_at");
  for (const t of taskList) {
    const status = t.done ? "done" : "open";
    const due = t.due_date ?? "";
    lines.push(`${t.id};${status};"${t.text.replace(/"/g, '""')}";${due};${t.created_at}`);
  }

  lines.push("");
  lines.push("=== ЗАМЕТКИ ===");
  lines.push("id;text;created_at");
  for (const n of noteList) {
    lines.push(`${n.id};"${n.text.replace(/"/g, '""')}";${n.created_at}`);
  }

  return lines.join("\n");
}