from __future__ import annotations

import logging
import sqlite3
from datetime import datetime

from aiogram import Bot

from bot.services import reminders
from bot.utils.tz import get_tz, now_local

log = logging.getLogger("bot")


async def send_due_reminder(bot: Bot, reminder: dict) -> bool:
    chat_id = reminder.get("deliver_chat_id") or reminder["user_id"]
    tz = get_tz()
    dt = datetime.fromisoformat(reminder["remind_at"])
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz)
    when = dt.astimezone(tz).strftime("%d.%m %H:%M")
    text = f"🔔 Напоминание #{reminder['id']} ({when}):\n{reminder['text']}"
    try:
        await bot.send_message(chat_id, text)
        return True
    except Exception as exc:
        log.warning("Reminder #%s delivery failed: %s", reminder["id"], exc)
        return False


async def process_due_reminders(bot: Bot, conn: sqlite3.Connection) -> int:
    now = now_local()
    due = reminders.get_due(conn, now)
    sent_count = 0
    for r in due:
        if await send_due_reminder(bot, r):
            reminders.mark_sent(conn, r["id"])
            sent_count += 1
    return sent_count