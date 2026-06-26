import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dataDir = path.join(rootDir, "data");

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "assistant.db");
export const db = new DatabaseSync(dbPath);

db.exec("PRAGMA journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    remind_at TEXT NOT NULL,
    deliver_chat_id INTEGER,
    sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    fact TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS knowledge (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    scope TEXT NOT NULL DEFAULT 'user',
    chat_id INTEGER,
    category TEXT NOT NULL DEFAULT 'fact',
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_prefs (
    user_id INTEGER PRIMARY KEY,
    active_mode TEXT NOT NULL DEFAULT 'default'
  );

  CREATE TABLE IF NOT EXISTS people (
    telegram_id INTEGER PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    last_name TEXT,
    display_name TEXT,
    role TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS person_facts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL,
    fact TEXT NOT NULL,
    taught_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_knowledge_user ON knowledge(owner_id);
  CREATE INDEX IF NOT EXISTS idx_person_facts_user ON person_facts(telegram_id);
  CREATE INDEX IF NOT EXISTS idx_knowledge_group ON knowledge(chat_id);
  CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_history(user_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
  CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(remind_at, sent);

  CREATE TABLE IF NOT EXISTS bootstrap_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS search_cache (
    query_norm TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    result_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_search_cache_updated ON search_cache(updated_at);

  CREATE TABLE IF NOT EXISTS ikea_watchlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    query TEXT NOT NULL,
    name TEXT,
    article TEXT,
    last_price REAL,
    url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_watchlist_user ON ikea_watchlist(user_id);
`);

try {
  db.exec(`ALTER TABLE reminders ADD COLUMN deliver_chat_id INTEGER`);
} catch {
  /* column already exists */
}

try {
  db.exec(`ALTER TABLE reminders ADD COLUMN created_by INTEGER`);
} catch {
  /* column already exists */
}

try {
  db.exec(`ALTER TABLE reminders ADD COLUMN source_chat_id INTEGER`);
} catch {
  /* column already exists */
}

db.exec(`
  CREATE TABLE IF NOT EXISTS recurring_reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    rule_kind TEXT NOT NULL,
    hour INTEGER NOT NULL,
    minute INTEGER NOT NULL,
    weekday INTEGER,
    month_day INTEGER,
    deliver_chat_id INTEGER,
    created_by INTEGER,
    source_chat_id INTEGER,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_fired_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_recurring_user ON recurring_reminders(user_id);
`);

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN due_date TEXT`);
} catch {
  /* column exists */
}

for (const sql of [
  `ALTER TABLE knowledge ADD COLUMN source_type TEXT NOT NULL DEFAULT 'manual'`,
  `ALTER TABLE knowledge ADD COLUMN web_query TEXT`,
  `ALTER TABLE knowledge ADD COLUMN last_verified TEXT`,
]) {
  try {
    db.exec(sql);
  } catch {
    /* column already exists */
  }
}