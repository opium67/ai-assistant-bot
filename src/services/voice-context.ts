import { config } from "../config.js";
import * as tasks from "./tasks.js";
import * as reminders from "./reminders.js";
import * as notes from "./notes.js";

/** Краткий контекст пользователя для Grok при разборе голосовых команд. */
export async function buildVoiceContext(userId: number): Promise<string> {
  const openTasks = tasks.getOpenTasks(userId).slice(0, 8);
  const upcoming = reminders.getUpcomingReminders(userId).slice(0, 5);
  const recentNotes = notes.listNotes(userId, 5);

  const lines: string[] = ["Контекст пользователя:"];

  if (openTasks.length > 0) {
    lines.push(
      "Открытые задачи:",
      ...openTasks.map((task) => {
        const due = task.due_date ? ` (до ${task.due_date})` : "";
        return `- #${task.id}: ${task.text}${due}`;
      })
    );
  } else {
    lines.push("Открытых задач нет.");
  }

  if (upcoming.length > 0) {
    lines.push(
      "Ближайшие напоминания:",
      reminders.formatRemindersList(upcoming, config.timezone)
    );
  } else {
    lines.push("Активных напоминаний нет.");
  }

  if (recentNotes.length > 0) {
    lines.push(
      "Недавние заметки:",
      ...recentNotes.map((note) => {
        const preview =
          note.text.length > 80 ? `${note.text.slice(0, 77)}...` : note.text;
        return `- #${note.id}: ${preview}`;
      })
    );
  } else {
    lines.push("Заметок нет.");
  }

  return lines.join("\n");
}