from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bot.config import TIMEZONE

_FALLBACK = timezone(timedelta(hours=3), name="MSK")


def get_tz() -> ZoneInfo | timezone:
    try:
        return ZoneInfo(TIMEZONE)
    except ZoneInfoNotFoundError:
        return _FALLBACK


def now_local() -> datetime:
    return datetime.now(get_tz())