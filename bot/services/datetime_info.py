from __future__ import annotations

from bot.utils.tz import get_tz, now_local

WEEKDAYS = (
    "понедельник",
    "вторник",
    "среда",
    "четверг",
    "пятница",
    "суббота",
    "воскресенье",
)


def datetime_reply() -> str:
    now = now_local()
    return (
        f"📅 Сегодня: {now.strftime('%d.%m.%Y')}\n"
        f"🕐 Время: {now.strftime('%H:%M')}\n"
        f"📆 День недели: {WEEKDAYS[now.weekday()]}"
    )


def looks_like_datetime_query(text: str) -> bool:
    t = text.lower()
    return any(
        k in t
        for k in (
            "который час",
            "какое время",
            "какое сегодня число",
            "какой день недели",
            "какая дата",
        )
    )