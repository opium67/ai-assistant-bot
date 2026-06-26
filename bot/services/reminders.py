from __future__ import annotations

import re
import sqlite3
from datetime import datetime, timedelta

from bot.utils.tz import get_tz, now_local


def _tz():
    return get_tz()


def add_reminder(
    conn: sqlite3.Connection,
    user_id: int,
    text: str,
    remind_at: datetime,
    deliver_chat_id: int | None = None,
) -> dict:
    cur = conn.execute(
        """INSERT INTO reminders (user_id, text, remind_at, deliver_chat_id)
           VALUES (?, ?, ?, ?)""",
        (user_id, text.strip(), remind_at.isoformat(), deliver_chat_id),
    )
    conn.commit()
    return get_reminder(conn, int(cur.lastrowid))


def get_reminder(conn: sqlite3.Connection, rid: int) -> dict:
    row = conn.execute(
        """SELECT id, user_id, text, remind_at, deliver_chat_id, sent, created_at
           FROM reminders WHERE id = ?""",
        (rid,),
    ).fetchone()
    return dict(row) if row else {}


def get_upcoming(conn: sqlite3.Connection, user_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT id, user_id, text, remind_at, deliver_chat_id, sent, created_at
           FROM reminders WHERE user_id = ? AND sent = 0
           ORDER BY remind_at ASC LIMIT 20""",
        (user_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def get_due(conn: sqlite3.Connection, now: datetime) -> list[dict]:
    rows = conn.execute(
        """SELECT id, user_id, text, remind_at, deliver_chat_id, sent, created_at
           FROM reminders WHERE sent = 0 AND remind_at <= ?
           ORDER BY remind_at ASC""",
        (now.isoformat(),),
    ).fetchall()
    return [dict(r) for r in rows]


def mark_sent(conn: sqlite3.Connection, rid: int) -> None:
    conn.execute("UPDATE reminders SET sent = 1 WHERE id = ?", (rid,))
    conn.commit()


def delete_reminder(conn: sqlite3.Connection, user_id: int, rid: int) -> bool:
    cur = conn.execute(
        "DELETE FROM reminders WHERE id = ? AND user_id = ? AND sent = 0",
        (rid, user_id),
    )
    conn.commit()
    return cur.rowcount > 0


def format_reminders_list(reminders: list[dict]) -> str:
    if not reminders:
        return "Напоминаний нет."
    tz = _tz()
    lines = []
    for r in reminders:
        dt = datetime.fromisoformat(r["remind_at"])
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=tz)
        when = dt.astimezone(tz).strftime("%d.%m %H:%M")
        lines.append(f"🔔 #{r['id']} — {when}: {r['text']}")
    return "\n".join(lines)


def build_reminders_reply(conn: sqlite3.Connection, user_id: int) -> str:
    return f"🔔 Твои напоминания:\n\n{format_reminders_list(get_upcoming(conn, user_id))}"


def _tomorrow_at(hour: int, minute: int) -> datetime:
    tz = _tz()
    now = now_local()
    target = (now + timedelta(days=1)).replace(
        hour=hour, minute=minute, second=0, microsecond=0
    )
    return target


def _today_at(hour: int, minute: int) -> datetime:
    tz = _tz()
    now = now_local()
    target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= now:
        target += timedelta(days=1)
    return target


def try_parse_reminder(text: str) -> tuple[str, datetime] | None:
    t = re.sub(r"\s+", " ", text.strip())

    m = re.search(r"через\s+(\d+)\s*(?:сек|с)\b", t, re.I)
    if m:
        secs = int(m.group(1))
        body = re.sub(r".*через\s+\d+\s*(?:сек|с)\s*", "", t, flags=re.I).strip()
        return body or "напоминание", now_local() + timedelta(seconds=secs)

    m = re.search(r"через\s+(\d+)\s*(?:мин|м)\b", t, re.I)
    if m:
        mins = int(m.group(1))
        body = re.sub(r".*через\s+\d+\s*(?:мин|м)\s*", "", t, flags=re.I).strip()
        return body or "напоминание", now_local() + timedelta(minutes=mins)

    m = re.search(r"через\s+(\d+)\s*(?:час|ч)\b", t, re.I)
    if m:
        hrs = int(m.group(1))
        body = re.sub(r".*через\s+\d+\s*(?:час|ч)\s*", "", t, flags=re.I).strip()
        return body or "напоминание", now_local() + timedelta(hours=hrs)

    m = re.search(
        r"завтра\s+(?:в|на)\s+(\d{1,2}):(\d{2})\s*(.*)$", t, re.I
    )
    if m:
        body = m.group(3).strip() or "напоминание"
        return body, _tomorrow_at(int(m.group(1)), int(m.group(2)))

    m = re.search(r"(?:напомни|напоминание).*?(\d{1,2}):(\d{2})\s+(.+)$", t, re.I)
    if m:
        return m.group(3).strip(), _today_at(int(m.group(1)), int(m.group(2)))

    m = re.match(r"^(\d{1,2}):(\d{2})\s+(.+)$", t)
    if m:
        return m.group(3).strip(), _today_at(int(m.group(1)), int(m.group(2)))

    return None


def looks_like_reminder_intent(text: str) -> bool:
    return bool(re.search(r"напомни|напоминание|remind", text, re.I))


def looks_like_list_reminders(text: str) -> bool:
    return bool(re.search(r"мои\s+напоминан|список\s+напомин|^напоминания$", text, re.I))