import { db } from "../db/database.js";
import { fuzzyTextMatch } from "../utils/fuzzy-text.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS user_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_user_notes_user ON user_notes(user_id);
`);

export interface UserNote {
  id: number;
  user_id: number;
  text: string;
  created_at: string;
}

export function listNotes(userId: number, limit = 20): UserNote[] {
  return db
    .prepare(
      `SELECT id, user_id, text, created_at
       FROM user_notes
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(userId, limit) as unknown as UserNote[];
}

export function addNote(userId: number, text: string): UserNote {
  const trimmed = text.trim();
  const result = db
    .prepare(`INSERT INTO user_notes (user_id, text) VALUES (?, ?)`)
    .run(userId, trimmed);

  return db
    .prepare(`SELECT id, user_id, text, created_at FROM user_notes WHERE id = ?`)
    .get(Number(result.lastInsertRowid)) as unknown as UserNote;
}

export function deleteNote(userId: number, noteId: number): boolean {
  const result = db
    .prepare(`DELETE FROM user_notes WHERE id = ? AND user_id = ?`)
    .run(noteId, userId);
  return Number(result.changes) > 0;
}

export function findNotesByQuery(userId: number, query: string): UserNote[] {
  const q = query.trim();
  if (!q) return [];
  return listNotes(userId).filter((note) => fuzzyTextMatch(note.text, q));
}

export type NoteDeleteResult =
  | { ok: true; note: UserNote }
  | { ok: false; error: "not_found"; hint: string }
  | { ok: false; error: "ambiguous"; notes: UserNote[]; query: string };

export function resolveNoteForDelete(
  userId: number,
  opts: { id?: number | "last"; query?: string }
): NoteDeleteResult {
  if (opts.id === "last") {
    const list = listNotes(userId);
    if (list.length === 0) {
      return { ok: false, error: "not_found", hint: "📝 Заметок для удаления нет" };
    }
    return { ok: true, note: list[0] };
  }

  if (typeof opts.id === "number") {
    const note = listNotes(userId, 50).find((n) => n.id === opts.id);
    if (note) return { ok: true, note };
    return { ok: false, error: "not_found", hint: `Заметка #${opts.id} не найдена` };
  }

  const query = opts.query?.trim();
  if (!query) {
    return {
      ok: false,
      error: "not_found",
      hint: "Укажи номер или текст: «удали заметку 1» / «удали заметку про встречу»",
    };
  }

  const matches = findNotesByQuery(userId, query);
  if (matches.length === 1) return { ok: true, note: matches[0] };
  if (matches.length === 0) {
    return { ok: false, error: "not_found", hint: `Заметка «${query}» не найдена` };
  }

  return { ok: false, error: "ambiguous", notes: matches, query };
}

export function deleteNoteByTarget(
  userId: number,
  opts: { id?: number | "last"; query?: string }
): NoteDeleteResult {
  const resolved = resolveNoteForDelete(userId, opts);
  if (!resolved.ok) return resolved;
  deleteNote(userId, resolved.note.id);
  return resolved;
}

export function formatNoteDeleteReply(result: NoteDeleteResult): string {
  if (result.ok) {
    const preview =
      result.note.text.length > 120 ? `${result.note.text.slice(0, 117)}...` : result.note.text;
    return `🗑 Заметка #${result.note.id} удалена:\n${preview}`;
  }
  if (result.error === "ambiguous") {
    const list = result.notes.map((n) => `#${n.id} — ${n.text.slice(0, 80)}`).join("\n");
    return (
      `Найдено несколько заметок по «${result.query}»:\n\n${list}\n\n` +
      `Уточни номер: «удали заметку 3»`
    );
  }
  return result.hint;
}

export function formatNotesList(notes: UserNote[]): string {
  if (notes.length === 0) {
    return "📝 Заметок пока нет.\n\nНажми «➕ Новая заметка» или напиши текст.";
  }

  return notes
    .map((note) => {
      const preview =
        note.text.length > 120 ? `${note.text.slice(0, 117)}...` : note.text;
      return `#${note.id} · ${preview}`;
    })
    .join("\n\n");
}