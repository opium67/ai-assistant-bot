import { db } from "../db/database.js";
import type { ChatMessage, UserMemory } from "../types/index.js";
import { config } from "../config.js";

export function getChatHistory(userId: number): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT role, content FROM chat_history
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(userId, config.maxHistoryMessages) as unknown as Array<{ role: string; content: string }>;

  return rows
    .reverse()
    .map((row) => ({
      role: row.role as ChatMessage["role"],
      content: row.content,
    }));
}

export function saveMessage(userId: number, role: ChatMessage["role"], content: string): void {
  db.prepare(`INSERT INTO chat_history (user_id, role, content) VALUES (?, ?, ?)`).run(
    userId,
    role,
    content
  );
}

export function clearChatHistory(userId: number): void {
  db.prepare(`DELETE FROM chat_history WHERE user_id = ?`).run(userId);
}

export function getUserFacts(userId: number): UserMemory[] {
  return db
    .prepare(
      `SELECT id, user_id, fact, created_at FROM user_memory
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 30`
    )
    .all(userId) as unknown as UserMemory[];
}

export function saveUserFact(userId: number, fact: string): void {
  db.prepare(`INSERT INTO user_memory (user_id, fact) VALUES (?, ?)`).run(userId, fact);
}

export function deleteUserFact(userId: number, factId: number): boolean {
  const result = db
    .prepare(`DELETE FROM user_memory WHERE id = ? AND user_id = ?`)
    .run(factId, userId);
  return Number(result.changes) > 0;
}

export function buildMemoryContext(userId: number): string {
  const facts = getUserFacts(userId);
  if (facts.length === 0) return "";

  const lines = facts.map((f) => `- ${f.fact}`).join("\n");
  return `\n\nЧто ты знаешь об этом пользователе:\n${lines}`;
}