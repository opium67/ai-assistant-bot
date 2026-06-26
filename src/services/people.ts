import type { Context } from "grammy";
import { db } from "../db/database.js";
import { BUILTIN_OWNER_ID } from "../data/builtin-knowledge.js";

export interface Person {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  display_name: string | null;
  role: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonFact {
  id: number;
  telegram_id: number;
  fact: string;
  taught_by: number | null;
  created_at: string;
}

export function syncPersonFromContext(ctx: Context): Person {
  const from = ctx.from!;
  const existing = getPerson(from.id);

  const person: Omit<Person, "created_at" | "updated_at"> = {
    telegram_id: from.id,
    username: from.username ?? existing?.username ?? null,
    first_name: from.first_name ?? existing?.first_name ?? null,
    last_name: from.last_name ?? existing?.last_name ?? null,
    display_name: existing?.display_name ?? from.first_name ?? null,
    role: existing?.role ?? null,
    notes: existing?.notes ?? null,
  };

  db.prepare(
    `INSERT INTO people (telegram_id, username, first_name, last_name, display_name, role, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(telegram_id) DO UPDATE SET
       username = excluded.username,
       first_name = excluded.first_name,
       last_name = excluded.last_name,
       display_name = COALESCE(people.display_name, excluded.display_name),
       updated_at = datetime('now')`
  ).run(
    person.telegram_id,
    person.username,
    person.first_name,
    person.last_name,
    person.display_name,
    person.role,
    person.notes
  );

  return getPerson(from.id)!;
}

export function getPerson(telegramId: number): Person | undefined {
  return db
    .prepare(
      `SELECT telegram_id, username, first_name, last_name, display_name, role, notes, created_at, updated_at
       FROM people WHERE telegram_id = ?`
    )
    .get(telegramId) as Person | undefined;
}

export function listPeople(limit = 30): Person[] {
  return db
    .prepare(
      `SELECT telegram_id, username, first_name, last_name, display_name, role, notes, created_at, updated_at
       FROM people ORDER BY updated_at DESC LIMIT ?`
    )
    .all(limit) as unknown as Person[];
}

export function updatePerson(
  telegramId: number,
  fields: Partial<Pick<Person, "display_name" | "role" | "notes" | "username" | "first_name" | "last_name">>
): Person | undefined {
  const current = getPerson(telegramId);
  if (!current) return undefined;

  db.prepare(
    `UPDATE people SET
      display_name = ?,
      role = ?,
      notes = ?,
      username = ?,
      first_name = ?,
      last_name = ?,
      updated_at = datetime('now')
     WHERE telegram_id = ?`
  ).run(
    fields.display_name ?? current.display_name,
    fields.role ?? current.role,
    fields.notes ?? current.notes,
    fields.username ?? current.username,
    fields.first_name ?? current.first_name,
    fields.last_name ?? current.last_name,
    telegramId
  );

  return getPerson(telegramId);
}

export function addPersonFact(
  telegramId: number,
  fact: string,
  taughtBy?: number
): PersonFact {
  const result = db
    .prepare(`INSERT INTO person_facts (telegram_id, fact, taught_by) VALUES (?, ?, ?)`)
    .run(telegramId, fact.trim(), taughtBy ?? null);

  return db
    .prepare(`SELECT id, telegram_id, fact, taught_by, created_at FROM person_facts WHERE id = ?`)
    .get(Number(result.lastInsertRowid)) as unknown as PersonFact;
}

export function getPersonFacts(telegramId: number, limit = 20): PersonFact[] {
  return db
    .prepare(
      `SELECT id, telegram_id, fact, taught_by, created_at FROM person_facts
       WHERE telegram_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(telegramId, limit) as unknown as PersonFact[];
}

function cleanPersonHint(raw: string): string {
  return raw
    .trim()
    .replace(/^@/, "")
    .replace(/^(?:для|у|к)\s+/i, "")
    .replace(/[.,!?;:]+$/g, "")
    .trim();
}

const ROLE_STEMS: Array<{
  stem: RegExp;
  canonical: string;
  techFallback?: boolean;
}> = [
  { stem: /^владель/i, canonical: "владелец" },
  { stem: /^основател/i, canonical: "основатель" },
  { stem: /^хозяин/i, canonical: "владелец" },
  { stem: /^owner$/i, canonical: "владелец" },
  { stem: /^тех/i, canonical: "тех", techFallback: true },
  { stem: /^техник/i, canonical: "тех", techFallback: true },
  { stem: /^админ/i, canonical: "тех", techFallback: true },
  { stem: /^менеджер/i, canonical: "менеджер" },
  { stem: /^директор/i, canonical: "директор" },
  { stem: /^коллег/i, canonical: "коллега" },
  { stem: /^участник/i, canonical: "участник" },
  { stem: /^сотрудник/i, canonical: "сотрудник" },
  { stem: /^команд/i, canonical: "команда" },
];

const PLURAL_ROLE_FORMS = new Set([
  "владельцы",
  "владельцев",
  "владельцам",
  "владельцами",
  "владельцах",
  "основатели",
  "основателей",
  "основателям",
]);

const ROLE_FORMS: Record<string, string[]> = {
  владелец: [
    "владелец",
    "владельца",
    "владельцу",
    "владельцем",
    "владельце",
    "владельцы",
    "владельцев",
    "владельцам",
    "владельцами",
    "владельцах",
  ],
  основатель: [
    "основатель",
    "основателя",
    "основателю",
    "основателем",
    "основатели",
    "основателей",
  ],
  менеджер: ["менеджер", "менеджера", "менеджеру", "менеджером", "менеджеры", "менеджеров"],
  директор: ["директор", "директора", "директору", "директором", "директора", "директоров"],
  коллега: ["коллега", "коллегу", "коллеге", "коллегой", "коллеги", "коллег"],
  участник: ["участник", "участника", "участнику", "участником", "участники", "участников"],
  сотрудник: ["сотрудник", "сотрудника", "сотруднику", "сотрудником", "сотрудники", "сотрудников"],
  тех: ["тех", "теха", "теху", "техом", "техе", "техник", "техника", "технику", "админ", "админа"],
};

export function isPluralRoleHint(hint: string): boolean {
  return PLURAL_ROLE_FORMS.has(cleanPersonHint(hint).toLowerCase());
}

function roleMatchesPerson(person: Person, canonical: string): boolean {
  const role = (person.role ?? "").toLowerCase();
  const notes = (person.notes ?? "").toLowerCase();
  if (canonical === "владелец" && (role.includes("тех") || role.includes("техник"))) {
    return false;
  }
  return role.includes(canonical) || notes.includes(canonical);
}

export function findPersonsByRole(hint: string): Person[] {
  const canonical = normalizeRoleHint(hint);
  if (!canonical) return [];

  const allPeople = listPeople(100);
  const matched = allPeople.filter((p) => roleMatchesPerson(p, canonical));

  if (matched.length > 0) return matched;

  const like = `%${canonical}%`;
  const factRows = db
    .prepare(
      `SELECT DISTINCT telegram_id FROM person_facts
       WHERE lower(fact) LIKE ?
       ORDER BY id DESC`
    )
    .all(like) as { telegram_id: number }[];

  const fromFacts = factRows
    .map((r) => getPerson(r.telegram_id))
    .filter((p): p is Person => {
      if (!p) return false;
      return roleMatchesPerson(p, canonical);
    });

  if (fromFacts.length > 0) return fromFacts;

  const stemRule = ROLE_STEMS.find((r) => r.stem.test(hint.toLowerCase()));
  if (stemRule?.techFallback) {
    const tech = getPerson(BUILTIN_OWNER_ID);
    return tech ? [tech] : [];
  }

  return [];
}

export function normalizeRoleHint(hint: string): string | null {
  const h = cleanPersonHint(hint).toLowerCase();
  if (!h) return null;

  for (const [canonical, forms] of Object.entries(ROLE_FORMS)) {
    if (forms.includes(h)) return canonical;
  }

  for (const { stem, canonical } of ROLE_STEMS) {
    if (stem.test(h)) return canonical;
  }

  return null;
}

export function findPersonByRole(hint: string): Person | undefined {
  const people = findPersonsByRole(hint);
  return people[0];
}

export function findPersonsByHint(ctx: Context, raw: string): Person[] {
  const hint = cleanPersonHint(raw);
  if (!hint) return [];

  if (isPluralRoleHint(hint)) {
    return findPersonsByRole(hint);
  }

  const canonical = normalizeRoleHint(hint);
  if (canonical) {
    const byRole = findPersonsByRole(hint);
    if (byRole.length > 0) return byRole;
  }

  const one = findPersonByHint(ctx, raw);
  return one ? [one] : [];
}

export function extractRoleHintFromText(text: string): string | null {
  const lower = text.toLowerCase();
  const words = lower.split(/\s+/).map((w) => w.replace(/[.,!?;:]+$/g, ""));

  for (const word of words) {
    if (normalizeRoleHint(word)) return word;
  }

  const allForms = Object.values(ROLE_FORMS)
    .flat()
    .sort((a, b) => b.length - a.length);
  for (const form of allForms) {
    if (lower.includes(form)) return form;
  }

  return null;
}

const NAME_ALIASES: Record<string, string[]> = {
  александр: ["саша", "саш", "саше", "сашу", "алекс", "шура"],
  александра: ["саша", "саше", "сашу", "алекс"],
  дмитрий: ["дима", "диме", "диму", "димой"],
  николай: ["коля", "коле", "колю"],
  михаил: ["миша", "мише", "мишу"],
  евгений: ["женя", "жене", "женю"],
  сергей: ["серёжа", "сережа", "сереже"],
  владимир: ["вова", "вове", "вову"],
  анастасия: ["настя", "насте", "настю"],
  екатерина: ["катя", "кате", "катю"],
  мария: ["маша", "маше", "машу"],
  ольга: ["оля", "оле", "олю"],
  иван: ["ваня", "ване", "ваню"],
  павел: ["паша", "паше", "пашу"],
};

function nameHintVariants(hint: string): string[] {
  const base = cleanPersonHint(hint).toLowerCase();
  if (!base) return [];

  const variants = new Set<string>([base]);

  for (const ending of ["а", "е", "у", "и", "ой", "ей", "ью", "я", "ы", "ом"]) {
    if (base.endsWith(ending) && base.length > 3) {
      variants.add(base.slice(0, -ending.length));
    }
  }

  if (base.length > 4) variants.add(base.slice(0, -1));
  if (base.length > 5) variants.add(base.slice(0, -2));

  for (const [canonical, aliases] of Object.entries(NAME_ALIASES)) {
    if (base === canonical || aliases.includes(base)) {
      variants.add(canonical);
      for (const alias of aliases) variants.add(alias);
    }
  }

  return [...variants].filter((v) => v.length >= 2);
}

function scorePersonMatch(person: Person, hint: string, variants: string[]): number {
  const fields = [
    person.display_name,
    person.first_name,
    person.last_name,
    person.username,
  ]
    .filter(Boolean)
    .map((v) => v!.toLowerCase());

  let best = 0;
  const h = hint.toLowerCase();
  const roleCanonical = normalizeRoleHint(hint);

  if (person.role) {
    const roleLower = person.role.toLowerCase();
    if (roleCanonical && roleLower.includes(roleCanonical)) best = Math.max(best, 130);
    for (const variant of variants) {
      if (roleLower.includes(variant)) best = Math.max(best, 85);
    }
  }

  for (const field of fields) {
    if (field === h) best = Math.max(best, 120);
    if (field.startsWith(h) || h.startsWith(field)) best = Math.max(best, 90);
    for (const part of field.split(/\s+/)) {
      if (part === h) best = Math.max(best, 110);
      if (variants.includes(part)) best = Math.max(best, 100);
    }
    for (const variant of variants) {
      if (field === variant) best = Math.max(best, 105);
      if (field.includes(variant) || variant.includes(field)) best = Math.max(best, 75);
    }
  }

  return best;
}

function findPersonInFacts(variants: string[]): Person | undefined {
  for (const variant of variants) {
    const like = `%${variant}%`;
    const row = db
      .prepare(
        `SELECT telegram_id FROM person_facts
         WHERE lower(fact) LIKE ?
            OR lower(fact) LIKE ?
            OR lower(fact) LIKE ?
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(`%зовут ${variant}%`, `%имя ${variant}%`, `%это ${variant}%`) as
      | { telegram_id: number }
      | undefined;

    if (row) return getPerson(row.telegram_id);
  }
  return undefined;
}

export function findPersonByHint(ctx: Context, raw: string): Person | undefined {
  const hint = cleanPersonHint(raw);
  if (!hint) return undefined;

  const mention = raw.trim().match(/@([a-zA-Z0-9_]{3,})/);
  if (mention) {
    const row = db
      .prepare(`SELECT telegram_id FROM people WHERE lower(username) = lower(?)`)
      .get(mention[1]) as { telegram_id: number } | undefined;
    if (row) return getPerson(row.telegram_id);
  }

  const idMatch = hint.match(/^(?:id|tg)?\s*(\d{6,})$/i) || hint.match(/^(\d{8,})$/);
  if (idMatch) return getPerson(Number(idMatch[1]));

  if (
    ctx.message?.reply_to_message?.from &&
    /^(?:ему|ей|его|её|этому|этой|этого|человеку)$/i.test(hint.toLowerCase())
  ) {
    const from = ctx.message.reply_to_message.from;
    syncPersonFromTelegramUser(from);
    return getPerson(from.id);
  }

  const byRole = findPersonByRole(hint);
  if (byRole) return byRole;

  const variants = nameHintVariants(hint);
  const allPeople = listPeople(100);
  let bestPerson: Person | undefined;
  let bestScore = 0;

  for (const person of allPeople) {
    const score = scorePersonMatch(person, hint, variants);
    if (score > bestScore) {
      bestScore = score;
      bestPerson = person;
    }
  }

  if (bestPerson && bestScore >= 75) return bestPerson;

  const fromFacts = findPersonInFacts(variants);
  if (fromFacts) return fromFacts;

  for (const variant of variants) {
    const like = `%${variant}%`;
    const row = db
      .prepare(
        `SELECT telegram_id FROM people
         WHERE lower(display_name) LIKE ?
            OR lower(first_name) LIKE ?
            OR lower(last_name) LIKE ?
            OR lower(username) LIKE ?
         ORDER BY updated_at DESC
         LIMIT 1`
      )
      .get(like, like, like, like) as { telegram_id: number } | undefined;

    if (row) return getPerson(row.telegram_id);
  }

  return undefined;
}

function syncPersonFromTelegramUser(from: {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}): void {
  db.prepare(
    `INSERT INTO people (telegram_id, username, first_name, last_name, display_name)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(telegram_id) DO UPDATE SET
       username = COALESCE(excluded.username, people.username),
       first_name = COALESCE(excluded.first_name, people.first_name),
       last_name = COALESCE(excluded.last_name, people.last_name),
       display_name = COALESCE(people.display_name, excluded.display_name),
       updated_at = datetime('now')`
  ).run(
    from.id,
    from.username ?? null,
    from.first_name ?? null,
    from.last_name ?? null,
    from.first_name ?? null
  );
}

export function resolvePersonTarget(ctx: Context, raw: string): number | null {
  const text = cleanPersonHint(raw).toLowerCase();

  if (!text || text === "меня" || text === "себя" || text === "me") {
    return ctx.from?.id ?? null;
  }

  const idMatch = text.match(/^(?:id|tg)?\s*(\d{6,})$/i) || text.match(/^(\d{8,})$/);
  if (idMatch) return Number(idMatch[1]);

  const mention = raw.trim().match(/@([a-zA-Z0-9_]{3,})/);
  if (mention) {
    const row = db
      .prepare(`SELECT telegram_id FROM people WHERE lower(username) = lower(?)`)
      .get(mention[1]) as { telegram_id: number } | undefined;
    if (row) return row.telegram_id;
  }

  if (
    ctx.message?.reply_to_message?.from &&
    /^(?:ему|ей|его|её|этому|этой|этого|человеку)$/i.test(text)
  ) {
    return ctx.message.reply_to_message.from.id;
  }

  const person = findPersonByHint(ctx, raw);
  return person?.telegram_id ?? null;
}

export function formatPersonShort(person: Person): string {
  const name =
    person.display_name ??
    person.first_name ??
    (person.username ? `@${person.username}` : `id${person.telegram_id}`);
  return person.username ? `${name} (@${person.username})` : name;
}

export function senderDisplayName(ctx: Context): string {
  const person = ctx.from ? getPerson(ctx.from.id) : undefined;
  return (
    person?.display_name ??
    ctx.from?.first_name ??
    (ctx.from?.username ? `@${ctx.from.username}` : "Кто-то")
  );
}

export function parsePersonLearnContent(content: string): {
  targetHint: string;
  info: string;
} {
  const trimmed = content.trim();
  const colonSplit = trimmed.match(/^(@?\S+|[а-яёa-z]+)\s*[:—-]\s*(.+)$/i);
  if (colonSplit) {
    return { targetHint: colonSplit[1], info: colonSplit[2].trim() };
  }

  const spaceSplit = trimmed.indexOf(" ");
  if (spaceSplit > 0) {
    return {
      targetHint: trimmed.slice(0, spaceSplit).trim(),
      info: trimmed.slice(spaceSplit + 1).trim(),
    };
  }

  return { targetHint: "меня", info: trimmed };
}

export function applyPersonInfo(telegramId: number, info: string, taughtBy?: number): Person {
  let person = getPerson(telegramId);
  if (!person) {
    db.prepare(
      `INSERT INTO people (telegram_id, display_name) VALUES (?, ?)`
    ).run(telegramId, null);
    person = getPerson(telegramId)!;
  }

  const lower = info.toLowerCase();
  const updates: Partial<Person> = {};

  const nameMatch = info.match(/(?:имя|зовут|это)\s+([А-ЯЁA-Z][а-яёa-z]+(?:\s+[А-ЯЁA-Z][а-яёa-z]+)?)/i);
  if (nameMatch) updates.display_name = nameMatch[1].trim();

  const roleMatch = info.match(/(?:роль|должность|позиция|работает как|это)\s*[:\s]+([^,.;]+)/i);
  if (roleMatch && !nameMatch) {
    updates.role = roleMatch[1].trim();
  } else if (/владелец|основатель|директор|менеджер|дизайнер|разработчик/i.test(info)) {
    const roleWord = info.match(
      /(владелец|основатель|директор|менеджер|дизайнер|разработчик)[^,.;]*/i
    );
    if (roleWord) updates.role = roleWord[1].trim();
  }

  if (/обращайся на ты/i.test(lower)) {
    addPersonFact(telegramId, "Обращаться на «ты»", taughtBy);
  }
  if (/обращайся на вы/i.test(lower)) {
    addPersonFact(telegramId, "Обращаться на «вы»", taughtBy);
  }
  if (/кратк/i.test(lower)) {
    addPersonFact(telegramId, "Предпочитает краткие ответы", taughtBy);
  }

  if (Object.keys(updates).length > 0) {
    updatePerson(telegramId, updates);
  }

  addPersonFact(telegramId, info, taughtBy);
  return getPerson(telegramId)!;
}

export function tryParsePersonTeachFromText(text: string): {
  targetHint: string;
  info: string;
} | null {
  const patterns = [
    /^запомни\s+про\s+(@?\S+)\s*[:—-]?\s*(.+)$/i,
    /^запомни\s+что\s+(@?\S+)\s+(.+)$/i,
    /^обучи\s+(?:про\s+)?(@?\S+)\s*[:—-]?\s*(.+)$/i,
    /^это\s+(@?\S+)\s*[,—-]\s*(.+)$/i,
    /^(@?\S+)\s+это\s+(.+)$/i,
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match) {
      return { targetHint: match[1], info: match[2].trim() };
    }
  }

  return null;
}

export function looksLikeWhoAmI(text: string): boolean {
  return /^(?:кто\s+я|кто\s+ты\s+меня\s+знаешь|мой\s+профиль|что\s+ты\s+обо\s+мне\s+знаешь)\??$/i.test(
    text.trim()
  );
}

export function looksLikeListPeople(text: string): boolean {
  return /^(?:кто\s+ты\s+знаешь|список\s+людей|все\s+профили|известные\s+люди)\??$/i.test(
    text.trim()
  );
}

export function formatPersonProfile(person: Person, facts: PersonFact[]): string {
  const name =
    person.display_name ??
    [person.first_name, person.last_name].filter(Boolean).join(" ") ??
    "Без имени";
  const username = person.username ? `@${person.username}` : "нет username";
  const lines = [
    `👤 ${name}`,
    `ID: ${person.telegram_id}`,
    `Username: ${username}`,
  ];

  if (person.role) lines.push(`Роль: ${person.role}`);
  if (person.notes) lines.push(`Заметки: ${person.notes}`);

  if (facts.length > 0) {
    lines.push("", "Выучено:");
    for (const fact of facts.slice(0, 10)) {
      lines.push(`• ${fact.fact}`);
    }
  }

  return lines.join("\n");
}

export function formatPeopleList(people: Person[]): string {
  if (people.length === 0) return "Пока никого не знаю. Обучи: /learn person @username Описание";

  return people
    .map((p) => {
      const name = p.display_name ?? p.first_name ?? `id${p.telegram_id}`;
      const user = p.username ? `@${p.username}` : "";
      const role = p.role ? ` — ${p.role}` : "";
      return `• ${name} ${user} (id ${p.telegram_id})${role}`;
    })
    .join("\n");
}

export function buildTeamRosterContext(): string {
  const roster = listPeople(50);
  if (roster.length === 0) return "";

  const lines = roster.map((p) => {
    const names = [p.display_name, p.first_name, p.last_name]
      .filter(Boolean)
      .join(" / ");
    const user = p.username ? `@${p.username}` : "без username";
    const role = p.role ? `, ${p.role}` : "";
    return `- ${names} (${user}, id ${p.telegram_id})${role}`;
  });

  return (
    "\n\nКоманда (по имени, @username, роли):\n" +
    "Роли: «тех» = Саша (админ бота), «владельцы/владельцев» = все с ролью владелец\n" +
    lines.join("\n")
  );
}

export function buildPersonContext(telegramId: number): string {
  const person = getPerson(telegramId);
  if (!person) return "";

  const facts = getPersonFacts(telegramId);
  const name =
    person.display_name ??
    [person.first_name, person.last_name].filter(Boolean).join(" ") ??
    "Пользователь";

  const lines = [
    `\n\nСейчас пишет: ${name}`,
    `Telegram ID: ${person.telegram_id}`,
  ];

  if (person.username) lines.push(`Username: @${person.username}`);
  if (person.role) lines.push(`Роль: ${person.role}`);
  if (person.notes) lines.push(`Заметки: ${person.notes}`);

  if (facts.length > 0) {
    lines.push("О человеке известно:");
    for (const fact of facts.slice(0, 12)) {
      lines.push(`- ${fact.fact}`);
    }
  }

  lines.push("Обращайся к человеку по имени, учитывай его роль и стиль.");

  return lines.join("\n");
}