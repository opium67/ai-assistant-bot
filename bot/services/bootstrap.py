from __future__ import annotations

import logging
import sqlite3

from bot.data.builtin_knowledge import (
    BUILTIN_KNOWLEDGE,
    BUILTIN_OWNER_ID,
    BUILTIN_PEOPLE,
    BUILTIN_SEED_VERSION,
)
from bot.services.learning import add_knowledge

log = logging.getLogger("bot")


def _get_meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute(
        "SELECT value FROM bootstrap_meta WHERE key = ?", (key,)
    ).fetchone()
    return row["value"] if row else None


def _set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        """INSERT INTO bootstrap_meta (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
        (key, value),
    )
    conn.commit()


def _knowledge_exists(conn: sqlite3.Connection, content: str, category: str) -> bool:
    row = conn.execute(
        """SELECT 1 FROM knowledge
           WHERE owner_id = ? AND category = ? AND content = ? LIMIT 1""",
        (BUILTIN_OWNER_ID, category, content),
    ).fetchone()
    return row is not None


def _person_fact_exists(conn: sqlite3.Connection, telegram_id: int, fact: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM person_facts WHERE telegram_id = ? AND fact = ? LIMIT 1",
        (telegram_id, fact),
    ).fetchone()
    return row is not None


def _add_person_fact(
    conn: sqlite3.Connection, telegram_id: int, fact: str, taught_by: int
) -> None:
    conn.execute(
        "INSERT INTO person_facts (telegram_id, fact, taught_by) VALUES (?, ?, ?)",
        (telegram_id, fact, taught_by),
    )
    conn.commit()


def _seed_people(conn: sqlite3.Connection) -> int:
    added = 0
    for seed in BUILTIN_PEOPLE:
        conn.execute(
            """INSERT INTO people (telegram_id, username, first_name, display_name, role)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(telegram_id) DO UPDATE SET
                 username = COALESCE(excluded.username, people.username),
                 first_name = COALESCE(excluded.first_name, people.first_name),
                 display_name = excluded.display_name,
                 role = excluded.role,
                 updated_at = datetime('now')""",
            (
                seed["telegram_id"],
                seed.get("username"),
                seed.get("first_name"),
                seed["display_name"],
                seed["role"],
            ),
        )
        conn.commit()
        for fact in seed["facts"]:
            if _person_fact_exists(conn, seed["telegram_id"], fact):
                continue
            _add_person_fact(conn, seed["telegram_id"], fact, BUILTIN_OWNER_ID)
            added += 1
    return added


def _seed_knowledge(conn: sqlite3.Connection) -> int:
    added = 0
    for item in BUILTIN_KNOWLEDGE:
        if _knowledge_exists(conn, item["content"], item["category"]):
            continue
        add_knowledge(
            conn,
            BUILTIN_OWNER_ID,
            item["content"],
            category=item["category"],
            scope="user",
            source_type="builtin",
        )
        added += 1
    return added


def run_bootstrap(conn: sqlite3.Connection, *, force: bool = False) -> dict[str, int]:
    current = _get_meta(conn, "seed_version")
    if not force and current == BUILTIN_SEED_VERSION:
        log.info("Bootstrap: актуально (v%s)", BUILTIN_SEED_VERSION)
        return {"people_facts": 0, "knowledge": 0}

    people_facts = _seed_people(conn)
    knowledge = _seed_knowledge(conn)
    _set_meta(conn, "seed_version", BUILTIN_SEED_VERSION)
    log.info(
        "Bootstrap v%s: люди +%d фактов, знания +%d записей",
        BUILTIN_SEED_VERSION,
        people_facts,
        knowledge,
    )
    return {"people_facts": people_facts, "knowledge": knowledge}