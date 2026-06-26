import { db } from "../db/database.js";

export type MenuMode =
  | "ikea"
  | "calc"
  | "translate"
  | "note_add"
  | "note_del"
  | "task_add"
  | "remind_add";

export interface MenuSession {
  user_id: number;
  mode: MenuMode;
  extra: string | null;
  created_at: string;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS menu_sessions (
    user_id INTEGER PRIMARY KEY,
    mode TEXT NOT NULL,
    extra TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export function getSession(userId: number): MenuSession | undefined {
  return db
    .prepare(
      `SELECT user_id, mode, extra, created_at FROM menu_sessions WHERE user_id = ?`
    )
    .get(userId) as MenuSession | undefined;
}

export function setSession(
  userId: number,
  mode: MenuMode,
  extra: string | null = null
): void {
  db.prepare(
    `INSERT INTO menu_sessions (user_id, mode, extra)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       mode = excluded.mode,
       extra = excluded.extra,
       created_at = datetime('now')`
  ).run(userId, mode, extra);
}

export function clearSession(userId: number): void {
  db.prepare(`DELETE FROM menu_sessions WHERE user_id = ?`).run(userId);
}

export function hasSession(userId: number): boolean {
  return Boolean(getSession(userId));
}