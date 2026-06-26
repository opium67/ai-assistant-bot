from __future__ import annotations

import sqlite3

MAX_HISTORY = 20


def get_chat_history(conn: sqlite3.Connection, user_id: int) -> list[dict[str, str]]:
    rows = conn.execute(
        """SELECT role, content FROM chat_history
           WHERE user_id = ? ORDER BY id DESC LIMIT ?""",
        (user_id, MAX_HISTORY),
    ).fetchall()
    return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]


def save_message(conn: sqlite3.Connection, user_id: int, role: str, content: str) -> None:
    conn.execute(
        "INSERT INTO chat_history (user_id, role, content) VALUES (?, ?, ?)",
        (user_id, role, content[:8000]),
    )
    conn.commit()


def build_memory_context(conn: sqlite3.Connection, user_id: int) -> str:
    rows = conn.execute(
        "SELECT fact FROM user_memory WHERE user_id = ? ORDER BY id DESC LIMIT 30",
        (user_id,),
    ).fetchall()
    if not rows:
        return ""
    lines = "\n".join(f"- {r['fact']}" for r in rows)
    return f"\n\nЧто ты знаешь об этом пользователе:\n{lines}"