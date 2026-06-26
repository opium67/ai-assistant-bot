from __future__ import annotations

import sqlite3

from bot.data.builtin_knowledge import MASTER_SYSTEM_PROMPT
from bot.services.learning import build_learning_context
from bot.services.memory import build_memory_context


def build_grok_prompt(
    conn: sqlite3.Connection,
    user_id: int,
    user_text: str,
    *,
    extra_system: str = "",
    history: list[dict[str, str]] | None = None,
) -> str:
    parts = [MASTER_SYSTEM_PROMPT]
    if extra_system:
        parts.append(extra_system)
    mem = build_memory_context(conn, user_id)
    if mem:
        parts.append(mem)
    learn = build_learning_context(conn, user_id)
    if learn:
        parts.append(learn)
    if history:
        hist_lines = []
        for msg in history[-10:]:
            role = "Пользователь" if msg["role"] == "user" else "Ассистент"
            hist_lines.append(f"{role}: {msg['content'][:500]}")
        if hist_lines:
            parts.append("\n\nНедавний диалог:\n" + "\n".join(hist_lines))
    parts.append(f"\n\nСообщение пользователя:\n{user_text}")
    return "\n".join(parts)