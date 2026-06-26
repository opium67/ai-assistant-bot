from __future__ import annotations

import sqlite3

from bot.services import reminders, tasks
from bot.services.currency import fetch_nbrb_rates, format_currency_reply
from bot.services.datetime_info import datetime_reply
from bot.services.weather import fetch_weather, format_weather_reply


async def build_digest(conn: sqlite3.Connection, user_id: int) -> str:
    parts = ["📊 Дайджест на сегодня", "", datetime_reply()]

    open_tasks = tasks.get_open_tasks(conn, user_id)
    parts.append(f"\n📋 Задачи ({len(open_tasks)}):")
    parts.append(tasks.format_tasks_list(open_tasks) if open_tasks else "  нет открытых")

    upcoming = reminders.get_upcoming(conn, user_id)
    parts.append(f"\n🔔 Напоминания ({len(upcoming)}):")
    parts.append(
        reminders.format_reminders_list(upcoming) if upcoming else "  нет активных"
    )

    weather = await fetch_weather("Minsk")
    if weather:
        parts.append("\n" + format_weather_reply(weather))

    try:
        rates = await fetch_nbrb_rates(["USD", "EUR", "PLN", "RUB"])
        if rates:
            parts.append("\n" + format_currency_reply(rates))
    except Exception:
        pass

    return "\n".join(parts)