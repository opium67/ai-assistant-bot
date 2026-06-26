from __future__ import annotations

import re
import sqlite3


def add_task(conn: sqlite3.Connection, user_id: int, text: str) -> dict:
    cur = conn.execute(
        "INSERT INTO tasks (user_id, text) VALUES (?, ?)",
        (user_id, text.strip()),
    )
    conn.commit()
    return get_task(conn, int(cur.lastrowid))


def get_task(conn: sqlite3.Connection, task_id: int) -> dict:
    row = conn.execute(
        "SELECT id, user_id, text, done, created_at FROM tasks WHERE id = ?",
        (task_id,),
    ).fetchone()
    return dict(row) if row else {}


def get_open_tasks(conn: sqlite3.Connection, user_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT id, user_id, text, done, created_at FROM tasks
           WHERE user_id = ? AND done = 0 ORDER BY id ASC""",
        (user_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def complete_task(conn: sqlite3.Connection, user_id: int, task_id: int) -> bool:
    cur = conn.execute(
        "UPDATE tasks SET done = 1 WHERE id = ? AND user_id = ? AND done = 0",
        (task_id, user_id),
    )
    conn.commit()
    return cur.rowcount > 0


def delete_task(conn: sqlite3.Connection, user_id: int, task_id: int) -> bool:
    cur = conn.execute(
        "DELETE FROM tasks WHERE id = ? AND user_id = ?",
        (task_id, user_id),
    )
    conn.commit()
    return cur.rowcount > 0


def format_tasks_list(tasks: list[dict]) -> str:
    if not tasks:
        return "Список задач пуст."
    return "\n".join(
        f"{'✅' if t['done'] else '⬜'} #{t['id']} — {t['text']}" for t in tasks
    )


def try_parse_add_task(text: str) -> str | None:
    patterns = [
        r"^(?:добавь|создай|новая)\s+задач[уи]?\s*[:—-]?\s*(.+)$",
        r"^задача\s*[:—-]\s*(.+)$",
    ]
    for p in patterns:
        m = re.match(p, text.strip(), re.I)
        if m and len(m.group(1).strip()) > 1:
            return m.group(1).strip()
    return None


def try_parse_done_task(text: str) -> int | None:
    m = re.match(r"^(?:готово|выполнено|done)\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None


def try_parse_delete_task(text: str) -> int | None:
    m = re.match(r"^(?:удали|отмени)\s+задач[уи]?\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None