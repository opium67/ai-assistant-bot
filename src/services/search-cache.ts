import { db } from "../db/database.js";
import type { WebSearchResult } from "./web-search.js";

const CACHE_TTL_HOURS = 24;

export function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isFresh(updatedAt: string): boolean {
  const row = db
    .prepare(
      `SELECT datetime(?) > datetime('now', '-${CACHE_TTL_HOURS} hours') AS fresh`
    )
    .get(updatedAt) as { fresh: number } | undefined;
  return Boolean(row?.fresh);
}

export function getCachedSearch(query: string): WebSearchResult | null {
  const norm = normalizeQuery(query);
  if (!norm) return null;

  const row = db
    .prepare(
      `SELECT result_json, updated_at FROM search_cache WHERE query_norm = ?`
    )
    .get(norm) as { result_json: string; updated_at: string } | undefined;

  if (!row || !isFresh(row.updated_at)) return null;

  try {
    return JSON.parse(row.result_json) as WebSearchResult;
  } catch {
    return null;
  }
}

export function saveSearchCache(query: string, result: WebSearchResult): void {
  const norm = normalizeQuery(query);
  if (!norm) return;

  db.prepare(
    `INSERT INTO search_cache (query_norm, query, result_json, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(query_norm) DO UPDATE SET
       query = excluded.query,
       result_json = excluded.result_json,
       updated_at = datetime('now')`
  ).run(norm, query.trim(), JSON.stringify(result));
}

export function purgeStaleSearchCache(): number {
  const result = db
    .prepare(
      `DELETE FROM search_cache
       WHERE datetime(updated_at) < datetime('now', '-${CACHE_TTL_HOURS} hours')`
    )
    .run();
  return Number(result.changes);
}