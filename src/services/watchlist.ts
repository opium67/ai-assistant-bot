import { db } from "../db/database.js";
import { fetchIkeaPlSearch, formatIkeaLinkedReply } from "./ikea-pl-search.js";

export interface WatchlistItem {
  id: number;
  user_id: number;
  query: string;
  name: string | null;
  article: string | null;
  last_price: number | null;
  url: string | null;
  created_at: string;
}

function parsePriceFromSearch(text: string): number | null {
  const match = text.match(/(\d+[.,]\d{2})\s*(?:PLN|zł|zl)/i);
  if (!match) return null;
  return Number(match[1].replace(",", "."));
}

export function addToWatchlist(
  userId: number,
  query: string,
  opts: { name?: string; article?: string; price?: number; url?: string } = {}
): WatchlistItem {
  const result = db
    .prepare(
      `INSERT INTO ikea_watchlist (user_id, query, name, article, last_price, url)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      query.trim(),
      opts.name ?? null,
      opts.article ?? null,
      opts.price ?? null,
      opts.url ?? null
    );
  return getById(Number(result.lastInsertRowid as number | bigint))!;
}

export function getWatchlist(userId: number): WatchlistItem[] {
  return db
    .prepare(
      `SELECT id, user_id, query, name, article, last_price, url, created_at
       FROM ikea_watchlist WHERE user_id = ? ORDER BY id DESC`
    )
    .all(userId) as unknown as WatchlistItem[];
}

export function getAllWatchlist(): WatchlistItem[] {
  return db
    .prepare(
      `SELECT id, user_id, query, name, article, last_price, url, created_at
       FROM ikea_watchlist ORDER BY id ASC`
    )
    .all() as unknown as WatchlistItem[];
}

export function removeFromWatchlist(userId: number, id: number): boolean {
  const result = db
    .prepare(`DELETE FROM ikea_watchlist WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  return Number(result.changes) > 0;
}

export function updateWatchlistPrice(id: number, price: number): void {
  db.prepare(`UPDATE ikea_watchlist SET last_price = ? WHERE id = ?`).run(price, id);
}

function getById(id: number): WatchlistItem | undefined {
  return db
    .prepare(
      `SELECT id, user_id, query, name, article, last_price, url, created_at
       FROM ikea_watchlist WHERE id = ?`
    )
    .get(id) as WatchlistItem | undefined;
}

export function formatWatchlist(items: WatchlistItem[]): string {
  if (items.length === 0) {
    return "Список отслеживания пуст.\n\nДобавь: /watch BILLY или /watch 12345678";
  }
  return items
    .map((item) => {
      const label = item.name ?? item.query;
      const price =
        item.last_price != null ? `${item.last_price} PLN` : "цена неизвестна";
      const art = item.article ? ` · арт. ${item.article}` : "";
      return `👁 #${item.id} ${label}${art} — ${price}`;
    })
    .join("\n");
}

export async function checkWatchlistPrices(
  notify: (userId: number, text: string) => Promise<void>
): Promise<number> {
  const items = getAllWatchlist();
  let alerts = 0;

  for (const item of items) {
    try {
      const search = await fetchIkeaPlSearch(item.query);
      const reply = formatIkeaLinkedReply(item.query, search);
      const newPrice = parsePriceFromSearch(reply);

      if (newPrice == null) continue;

      const oldPrice = item.last_price;
      updateWatchlistPrice(item.id, newPrice);

      if (oldPrice != null && Math.abs(newPrice - oldPrice) >= 1) {
        const delta = newPrice - oldPrice;
        const arrow = delta > 0 ? "📈" : "📉";
        await notify(
          item.user_id,
          `${arrow} <b>IKEA watchlist</b>\n\n` +
            `${item.name ?? item.query}\n` +
            `Было: ${oldPrice} PLN → Сейчас: ${newPrice} PLN\n` +
            `(Δ ${delta > 0 ? "+" : ""}${delta.toFixed(2)} PLN)`
        );
        alerts++;
      }
    } catch {
      /* skip item */
    }
  }

  return alerts;
}