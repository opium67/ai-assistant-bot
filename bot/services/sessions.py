from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from typing import Literal

MenuMode = Literal["ikea", "calc", "translate", "note_add", "note_del", "task_add", "remind_add"]


@dataclass
class MenuSession:
    user_id: int
    mode: MenuMode
    extra: str | None


def get_session(conn: sqlite3.Connection, user_id: int) -> MenuSession | None:
    row = conn.execute(
        "SELECT user_id, mode, extra FROM menu_sessions WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if not row:
        return None
    return MenuSession(user_id=row["user_id"], mode=row["mode"], extra=row["extra"])


def set_session(
    conn: sqlite3.Connection,
    user_id: int,
    mode: MenuMode,
    extra: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO menu_sessions (user_id, mode, extra)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            mode = excluded.mode,
            extra = excluded.extra,
            created_at = datetime('now')
        """,
        (user_id, mode, extra),
    )
    conn.commit()


def clear_session(conn: sqlite3.Connection, user_id: int) -> None:
    conn.execute("DELETE FROM menu_sessions WHERE user_id = ?", (user_id,))
    conn.commit()