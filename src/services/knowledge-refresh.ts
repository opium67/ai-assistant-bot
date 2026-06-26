import { db } from "../db/database.js";
import { BUILTIN_OWNER_ID } from "../data/builtin-knowledge.js";
import * as grok from "./grok.js";
import * as learning from "./learning.js";
import {
  formatWebContext,
  searchWeb,
  type WebSearchResult,
} from "./web-search.js";
import { getCachedSearch, saveSearchCache } from "./search-cache.js";

const REFRESH_BATCH = 15;

export interface RefreshStats {
  checked: number;
  updated: number;
  failed: number;
  skipped: number;
}

interface StaleWebFact {
  id: number;
  owner_id: number;
  web_query: string;
  content: string;
}

export function getStaleWebFacts(limit = REFRESH_BATCH): StaleWebFact[] {
  return db
    .prepare(
      `SELECT id, owner_id, web_query, content
       FROM knowledge
       WHERE source_type = 'web'
         AND web_query IS NOT NULL
         AND web_query != ''
         AND (
           last_verified IS NULL
           OR datetime(last_verified) < datetime('now', '-1 day')
         )
       ORDER BY COALESCE(last_verified, '1970-01-01'), id ASC
       LIMIT ?`
    )
    .all(limit) as unknown as StaleWebFact[];
}

async function resolveSearch(query: string): Promise<WebSearchResult | null> {
  const cached = getCachedSearch(query);
  if (cached) return cached;

  const result = await searchWeb(query);
  if (result) saveSearchCache(query, result);
  return result;
}

function buildUpdatedContent(
  query: string,
  answer: string,
  search: WebSearchResult | null
): string {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 180);
  const a = answer.replace(/\s+/g, " ").trim().slice(0, 350);
  const sources = search?.sources?.length ? search.sources.join(", ") : "интернет";
  const date = new Date().toISOString().slice(0, 10);
  return `${q} → ${a} [${sources}, ${date}]`;
}

async function refreshOneFact(fact: StaleWebFact): Promise<boolean> {
  const query = fact.web_query.trim();
  if (!query) return false;

  const searchResult = await resolveSearch(query);
  if (!searchResult) return false;

  const webContext = formatWebContext(searchResult);
  const memoryContext = learning.buildLearningContext(fact.owner_id);

  let answer: string;
  try {
    answer = await grok.chat(fact.owner_id, query, [], memoryContext, {
      webContext,
      allowGrokWeb: false,
    });
  } catch (error) {
    console.error(`refresh fact #${fact.id} grok failed:`, error);
    return false;
  }

  if (!answer || answer.length < 20) return false;

  const content = buildUpdatedContent(query, answer, searchResult);
  db.prepare(
    `UPDATE knowledge
     SET content = ?, last_verified = datetime('now')
     WHERE id = ?`
  ).run(content, fact.id);

  return true;
}

export async function refreshStaleWebKnowledge(): Promise<RefreshStats> {
  const stats: RefreshStats = { checked: 0, updated: 0, failed: 0, skipped: 0 };
  const facts = getStaleWebFacts();

  console.log(`Knowledge refresh: ${facts.length} stale web facts`);

  for (const fact of facts) {
    stats.checked++;
    try {
      const ok = await refreshOneFact(fact);
      if (ok) stats.updated++;
      else stats.skipped++;
    } catch (error) {
      stats.failed++;
      console.error(`refresh fact #${fact.id} error:`, error);
    }
  }

  console.log(
    `Knowledge refresh done: updated=${stats.updated} skipped=${stats.skipped} failed=${stats.failed}`
  );
  return stats;
}

export function countStaleWebFacts(): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM knowledge
       WHERE source_type = 'web'
         AND web_query IS NOT NULL
         AND (
           last_verified IS NULL
           OR datetime(last_verified) < datetime('now', '-1 day')
         )`
    )
    .get() as { cnt: number };
  return row.cnt;
}

export function touchOwnerWebFacts(ownerId: number = BUILTIN_OWNER_ID): void {
  db.prepare(
    `UPDATE knowledge
     SET last_verified = datetime('now')
     WHERE owner_id = ? AND source_type = 'web' AND web_query IS NOT NULL`
  ).run(ownerId);
}