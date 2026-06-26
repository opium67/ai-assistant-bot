import { db } from "../db/database.js";
import { config } from "../config.js";

function setMeta(key: string, value: string): void {
  db.prepare(
    `INSERT INTO bootstrap_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

function getMeta(key: string): string | null {
  const row = db.prepare(`SELECT value FROM bootstrap_meta WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function touchPrimaryGroupChatId(chatId: number): void {
  if (!Number.isFinite(chatId)) return;
  setMeta("primary_group_chat_id", String(chatId));
}

export function getPrimaryGroupChatId(): number | null {
  const fromEnv = process.env.TELEGRAM_GROUP_CHAT_ID?.trim();
  if (fromEnv) {
    const id = Number(fromEnv);
    if (Number.isFinite(id)) return id;
  }

  const stored = getMeta("primary_group_chat_id");
  if (stored) {
    const id = Number(stored);
    if (Number.isFinite(id)) return id;
  }

  return null;
}

export function getConfiguredGroupLabel(): string {
  const id = getPrimaryGroupChatId();
  return id ? `группа #${id}` : "группа (ещё не привязана — напиши боту в группе)";
}