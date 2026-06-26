import { db } from "../db/database.js";
import {
  BUILTIN_KNOWLEDGE,
  BUILTIN_OWNER_ID,
  BUILTIN_PEOPLE,
  BUILTIN_SEED_VERSION,
} from "../data/builtin-knowledge.js";
import { addPersonFact } from "./people.js";
import { addKnowledge } from "./learning.js";

function getMeta(key: string): string | null {
  const row = db
    .prepare(`SELECT value FROM bootstrap_meta WHERE key = ?`)
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function setMeta(key: string, value: string): void {
  db.prepare(
    `INSERT INTO bootstrap_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

function knowledgeExists(content: string, category: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM knowledge
       WHERE owner_id = ? AND category = ? AND content = ?
       LIMIT 1`
    )
    .get(BUILTIN_OWNER_ID, category, content);
  return Boolean(row);
}

function personFactExists(telegramId: number, fact: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM person_facts
       WHERE telegram_id = ? AND fact = ?
       LIMIT 1`
    )
    .get(telegramId, fact);
  return Boolean(row);
}

function syncCoreRoles(): void {
  for (const seed of BUILTIN_PEOPLE) {
    db.prepare(
      `UPDATE people SET role = ?, display_name = ?, updated_at = datetime('now')
       WHERE telegram_id = ?`
    ).run(seed.role, seed.display_name, seed.telegram_id);
  }

  db.prepare(
    `DELETE FROM person_facts
     WHERE telegram_id = ? AND (
       fact LIKE '%владелец бота%'
       OR fact LIKE '%Главный пользователь и владелец%'
     )`
  ).run(BUILTIN_OWNER_ID);
}

function removeOutdatedBuiltinData(): void {
  db.prepare(
    `DELETE FROM person_facts
     WHERE fact LIKE '%Landhaft%'
        OR fact LIKE '%Олег%'
        OR fact LIKE '%IKEA%'`
  ).run();

  db.prepare(
    `DELETE FROM knowledge
     WHERE owner_id = ?
       AND (
         content LIKE '%Landhaft%'
         OR content LIKE '%Олег%'
         OR content LIKE '%в РФ%'
         OR content LIKE '%в Россию%'
         OR content LIKE '%России официально%'
         OR content LIKE '%Финляндия, Польша, Литва%'
         OR content LIKE '%из европейских магазинов%'
         OR content LIKE '%выкуп в ЕС%'
         OR content LIKE '%из Европы под заказ%'
         OR content LIKE '%из Европы%'
       )`
  ).run(BUILTIN_OWNER_ID);

  db.prepare(
    `DELETE FROM person_facts
     WHERE fact LIKE '%из Европы%'
        OR fact LIKE '%Москва%'
        OR fact LIKE '%в Россию%'`
  ).run();
}

function seedPeople(): number {
  let added = 0;

  for (const seed of BUILTIN_PEOPLE) {
    db.prepare(
      `INSERT INTO people (telegram_id, username, first_name, display_name, role)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(telegram_id) DO UPDATE SET
         username = COALESCE(excluded.username, people.username),
         first_name = COALESCE(excluded.first_name, people.first_name),
         display_name = excluded.display_name,
         role = excluded.role,
         updated_at = datetime('now')`
    ).run(
      seed.telegram_id,
      seed.username,
      seed.first_name,
      seed.display_name,
      seed.role
    );

    for (const fact of seed.facts) {
      if (personFactExists(seed.telegram_id, fact)) continue;
      addPersonFact(seed.telegram_id, fact, BUILTIN_OWNER_ID);
      added++;
    }
  }

  return added;
}

function seedKnowledge(): number {
  let added = 0;

  for (const item of BUILTIN_KNOWLEDGE) {
    if (knowledgeExists(item.content, item.category)) continue;
    addKnowledge(BUILTIN_OWNER_ID, item.content, {
      category: item.category,
      scope: "user",
      sourceType: "builtin",
    });
    added++;
  }

  return added;
}

export function runBootstrap(force = false): { peopleFacts: number; knowledge: number } {
  const current = getMeta("seed_version");

  if (!force && current === BUILTIN_SEED_VERSION) {
    console.log(`Bootstrap: актуально (v${BUILTIN_SEED_VERSION})`);
    return { peopleFacts: 0, knowledge: 0 };
  }

  removeOutdatedBuiltinData();
  syncCoreRoles();
  const peopleFacts = seedPeople();
  const knowledge = seedKnowledge();

  setMeta("seed_version", BUILTIN_SEED_VERSION);
  console.log(
    `Bootstrap: v${BUILTIN_SEED_VERSION} — люди +${peopleFacts} фактов, знания +${knowledge} записей`
  );

  return { peopleFacts, knowledge };
}