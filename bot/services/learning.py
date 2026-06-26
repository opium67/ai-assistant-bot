from __future__ import annotations

import re
import sqlite3

CATEGORIES = ("fact", "rule", "style", "business")


def parse_learn_input(text: str) -> tuple[str, str]:
    trimmed = text.strip()
    parts = trimmed.split(None, 1)
    if len(parts) == 2 and parts[0].lower() in CATEGORIES:
        return parts[0].lower(), parts[1].strip()
    return "fact", trimmed


def add_knowledge(
    conn: sqlite3.Connection,
    owner_id: int,
    content: str,
    *,
    category: str = "fact",
    scope: str = "user",
    source_type: str = "manual",
) -> int:
    cur = conn.execute(
        """INSERT INTO knowledge (owner_id, scope, category, content, source_type)
           VALUES (?, ?, ?, ?, ?)""",
        (owner_id, scope, category, content.strip(), source_type),
    )
    conn.commit()
    return int(cur.lastrowid)


def build_learning_context(conn: sqlite3.Connection, user_id: int) -> str:
    rows = conn.execute(
        """SELECT category, content FROM knowledge
           WHERE owner_id = ? OR scope = 'group'
           ORDER BY id DESC LIMIT 40""",
        (user_id,),
    ).fetchall()
    if not rows:
        return ""
    blocks: dict[str, list[str]] = {}
    for r in rows:
        blocks.setdefault(r["category"], []).append(r["content"])
    lines = ["\n\nБаза знаний бота:"]
    for cat, items in blocks.items():
        lines.append(f"\n[{cat}]")
        lines.extend(f"- {i}" for i in items[:15])
    return "\n".join(lines)


def try_parse_teach(text: str) -> str | None:
    m = re.match(r"^запомни[,:]?\s+(.+)$", text.strip(), re.I)
    return m.group(1).strip() if m else None