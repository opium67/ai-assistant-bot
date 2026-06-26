import { db } from "../db/database.js";
import { buildPersonContext, buildTeamRosterContext } from "./people.js";
import { getPersona } from "./personas.js";
import * as memory from "./memory.js";
import { normalizeQuery } from "./search-cache.js";
import { stripUrlsFromText } from "../utils/reply-format.js";

export type KnowledgeCategory = "fact" | "rule" | "style" | "business";
export type KnowledgeScope = "user" | "group";

export interface KnowledgeItem {
  id: number;
  owner_id: number;
  scope: KnowledgeScope;
  chat_id: number | null;
  category: KnowledgeCategory;
  content: string;
  created_at: string;
}

const CATEGORIES: KnowledgeCategory[] = ["fact", "rule", "style", "business"];

export function parseLearnInput(input: string): {
  category: KnowledgeCategory;
  content: string;
} {
  const trimmed = input.trim();
  const firstSpace = trimmed.indexOf(" ");

  if (firstSpace === -1) {
    return { category: "fact", content: trimmed };
  }

  const maybeCategory = trimmed.slice(0, firstSpace).toLowerCase();
  if (CATEGORIES.includes(maybeCategory as KnowledgeCategory)) {
    return {
      category: maybeCategory as KnowledgeCategory,
      content: trimmed.slice(firstSpace + 1).trim(),
    };
  }

  return { category: "fact", content: trimmed };
}

export function addKnowledge(
  ownerId: number,
  content: string,
  options: {
    category?: KnowledgeCategory;
    scope?: KnowledgeScope;
    chatId?: number | null;
    sourceType?: "manual" | "web" | "builtin";
    webQuery?: string | null;
  } = {}
): KnowledgeItem {
  const category = options.category ?? "fact";
  const scope = options.scope ?? "user";
  const chatId = scope === "group" ? (options.chatId ?? null) : null;
  const sourceType = options.sourceType ?? "manual";

  const result = db
    .prepare(
      `INSERT INTO knowledge (owner_id, scope, chat_id, category, content, source_type, web_query, last_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .run(
      ownerId,
      scope,
      chatId,
      category,
      content.trim(),
      sourceType,
      options.webQuery ?? null
    );

  return getKnowledgeById(Number(result.lastInsertRowid))!;
}

export function upsertWebKnowledge(
  ownerId: number,
  content: string,
  options: {
    webQuery: string;
    scope?: KnowledgeScope;
    chatId?: number | null;
  }
): KnowledgeItem {
  const scope = options.scope ?? "user";
  const chatId = scope === "group" ? (options.chatId ?? null) : null;
  const webQuery = options.webQuery.trim();

  const existing = db
    .prepare(
      `SELECT id FROM knowledge
       WHERE owner_id = ? AND source_type = 'web' AND web_query = ?
         AND (scope = 'user' OR (scope = 'group' AND chat_id = ?))
       LIMIT 1`
    )
    .get(ownerId, webQuery, chatId ?? null) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE knowledge
       SET content = ?, last_verified = datetime('now')
       WHERE id = ?`
    ).run(content.trim(), existing.id);
    return getKnowledgeById(existing.id)!;
  }

  return addKnowledge(ownerId, content, {
    category: "fact",
    scope,
    chatId,
    sourceType: "web",
    webQuery,
  });
}

export interface CachedWebAnswer {
  answer: string;
  verifiedDate: string;
}

export function findFreshWebFact(
  userId: number,
  question: string,
  chatId?: number | null
): CachedWebAnswer | null {
  const webQuery = normalizeQuery(question);
  if (!webQuery) return null;

  const row = db
    .prepare(
      `SELECT content, last_verified FROM knowledge
       WHERE owner_id = ? AND source_type = 'web' AND web_query = ?
         AND (
           (scope = 'user')
           OR (scope = 'group' AND chat_id = ?)
         )
         AND datetime(last_verified) > datetime('now', '-1 day')
       ORDER BY id DESC
       LIMIT 1`
    )
    .get(userId, webQuery, chatId ?? null) as
    | { content: string; last_verified: string }
    | undefined;

  if (!row) return null;

  const match = row.content.match(/^(.+?)\s*→\s*(.+?)(?:\s*\[[^\]]+\])?$/);
  if (!match?.[2]) return null;

  const verifiedDate = row.last_verified?.slice(0, 10) ?? "недавно";
  return { answer: stripUrlsFromText(match[2].trim()), verifiedDate };
}

export function getKnowledge(
  userId: number,
  chatId?: number | null,
  limit = 40
): KnowledgeItem[] {
  const groupId = chatId ?? null;
  return db
    .prepare(
      `SELECT id, owner_id, scope, chat_id, category, content, created_at
       FROM knowledge
       WHERE (scope = 'user' AND owner_id = ?)
          OR (scope = 'group' AND chat_id = ?)
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(userId, groupId, limit) as unknown as KnowledgeItem[];
}

export function deleteKnowledge(
  userId: number,
  knowledgeId: number,
  chatId?: number | null
): boolean {
  const result = db
    .prepare(
      `DELETE FROM knowledge
       WHERE id = ?
         AND (
           (scope = 'user' AND owner_id = ?)
           OR (scope = 'group' AND chat_id = ?)
         )`
    )
    .run(knowledgeId, userId, chatId ?? null);
  return Number(result.changes) > 0;
}

function getKnowledgeById(id: number): KnowledgeItem | undefined {
  return db
    .prepare(
      `SELECT id, owner_id, scope, chat_id, category, content, created_at
       FROM knowledge WHERE id = ?`
    )
    .get(id) as unknown as KnowledgeItem | undefined;
}

export function getUserMode(userId: number): string {
  const row = db
    .prepare(`SELECT active_mode FROM user_prefs WHERE user_id = ?`)
    .get(userId) as { active_mode: string } | undefined;
  return row?.active_mode ?? "default";
}

export function setUserMode(userId: number, mode: string): void {
  db.prepare(
    `INSERT INTO user_prefs (user_id, active_mode) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET active_mode = excluded.active_mode`
  ).run(userId, mode);
}

const CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  fact: "факт",
  rule: "правило",
  style: "стиль",
  business: "бизнес",
};

export function formatKnowledgeList(items: KnowledgeItem[]): string {
  if (items.length === 0) {
    return "База знаний пуста. Обучи: /learn правило Всегда отвечай кратко";
  }

  return items
    .map(
      (item) =>
        `#${item.id} [${CATEGORY_LABELS[item.category]}${item.scope === "group" ? ", группа" : ""}] ${item.content}`
    )
    .join("\n");
}

export function buildLearningContext(userId: number, chatId?: number | null): string {
  const parts: string[] = [buildPersonContext(userId), buildTeamRosterContext()];

  const mode = getUserMode(userId);
  const persona = getPersona(mode);
  if (persona?.prompt) {
    parts.push(`\n\n${persona.prompt}`);
  }

  const legacyFacts = memory.getUserFacts(userId);
  if (legacyFacts.length > 0) {
    parts.push(
      "\n\nФакты о пользователе:\n" +
        legacyFacts.map((f) => `- ${f.fact}`).join("\n")
    );
  }

  const knowledge = getKnowledge(userId, chatId);
  if (knowledge.length > 0) {
    const grouped = {
      rule: [] as string[],
      style: [] as string[],
      business: [] as string[],
      fact: [] as string[],
    };

    for (const item of knowledge) {
      grouped[item.category].push(item.content);
    }

    if (grouped.rule.length) {
      parts.push("\n\nПравила (соблюдай всегда):\n" + grouped.rule.map((r) => `- ${r}`).join("\n"));
    }
    if (grouped.style.length) {
      parts.push("\n\nСтиль общения:\n" + grouped.style.map((s) => `- ${s}`).join("\n"));
    }
    if (grouped.business.length) {
      parts.push("\n\nБизнес-контекст:\n" + grouped.business.map((b) => `- ${b}`).join("\n"));
    }
    if (grouped.fact.length) {
      parts.push("\n\nВыученные факты:\n" + grouped.fact.map((f) => `- ${f}`).join("\n"));
    }
  }

  return parts.join("");
}

export function tryParseTeachFromText(text: string): string | null {
  if (/запомни\s+про\s+|обучи\s+про\s+|^это\s+@/i.test(text.trim())) {
    return null;
  }

  const patterns = [
    /^запомни[,:]?\s+(.+)/i,
    /^выучи[,:]?\s+(.+)/i,
    /^обучи[,:]?\s+(.+)/i,
    /^запомни что\s+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match?.[1]) return match[1].trim();
  }

  return null;
}