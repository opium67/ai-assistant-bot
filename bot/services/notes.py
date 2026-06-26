from __future__ import annotations

import sqlite3


def list_notes(conn: sqlite3.Connection, user_id: int, limit: int = 20) -> list[dict]:
    rows = conn.execute(
        """SELECT id, user_id, text, created_at FROM user_notes
           WHERE user_id = ? ORDER BY id DESC LIMIT ?""",
        (user_id, limit),
    ).fetchall()
    return [dict(r) for r in rows]


def add_note(conn: sqlite3.Connection, user_id: int, text: str) -> dict:
    cur = conn.execute(
        "INSERT INTO user_notes (user_id, text) VALUES (?, ?)",
        (user_id, text.strip()),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, user_id, text, created_at FROM user_notes WHERE id = ?",
        (int(cur.lastrowid),),
    ).fetchone()
    return dict(row)


def delete_note(conn: sqlite3.Connection, user_id: int, note_id: int) -> bool:
    cur = conn.execute(
        "DELETE FROM user_notes WHERE id = ? AND user_id = ?",
        (note_id, user_id),
    )
    conn.commit()
    return cur.rowcount > 0


def format_notes_list(notes: list[dict]) -> str:
    if not notes:
        return "📝 Заметок пока нет."
    lines = []
    for n in notes:
        preview = n["text"][:120] + ("..." if len(n["text"]) > 120 else "")
        lines.append(f"#{n['id']} · {preview}")
    return "\n\n".join(lines)