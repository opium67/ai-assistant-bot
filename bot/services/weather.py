from __future__ import annotations

import re

import httpx

USER_AGENT = "GrandisGroupBot/1.0 (Telegram assistant)"
DEFAULT_CITY = "Minsk"

CITY_ALIASES: dict[str, str] = {
    "минск": "Minsk",
    "минске": "Minsk",
    "беларус": "Minsk",
    "беларуси": "Minsk",
    "варшав": "Warsaw",
    "варшаве": "Warsaw",
    "польш": "Warsaw",
    "польше": "Warsaw",
    "москв": "Moscow",
    "москве": "Moscow",
    "гомел": "Gomel",
    "гомеле": "Gomel",
    "брест": "Brest",
    "бресте": "Brest",
}

CITY_LABELS: dict[str, str] = {
    "Minsk": "Минск",
    "Warsaw": "Варшава",
    "Moscow": "Москва",
    "Gomel": "Гомель",
    "Brest": "Брест",
}


def looks_like_weather_query(text: str) -> bool:
    return bool(
        re.search(
            r"погод|температур|градус|дожд|снег|ветер|осадк|прогноз|мороз|холодно",
            text,
            re.I,
        )
    )


def parse_weather_location(text: str) -> str:
    lower = text.lower()
    for alias, city in CITY_ALIASES.items():
        if alias in lower:
            return city
    return DEFAULT_CITY


def _weather_emoji(desc: str, temp: float) -> str:
    d = desc.lower()
    if re.search(r"снег|метел", d):
        return "❄️"
    if re.search(r"дожд|ливн", d):
        return "🌧"
    if re.search(r"ясн|солнеч", d):
        return "☀️"
    if re.search(r"облач|пасмур", d):
        return "☁️"
    if temp >= 25:
        return "🌤"
    if temp <= 0:
        return "🥶"
    return "🌡"


async def fetch_weather(city: str) -> dict | None:
    url = f"https://wttr.in/{city}?lang=ru&format=j1"
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(url, headers={"User-Agent": USER_AGENT})
        if res.status_code != 200:
            return None
        data = res.json()
        cur = (data.get("current_condition") or [{}])[0]
        if not cur.get("temp_C"):
            return None
        today = (data.get("weather") or [{}])[0]
        tomorrow = (data.get("weather") or [{}, {}])[1] if len(data.get("weather") or []) > 1 else {}
        resolved = (
            ((data.get("nearest_area") or [{}])[0].get("areaName") or [{}])[0].get("value")
            or city
        )
        return {
            "city": resolved,
            "city_label": CITY_LABELS.get(resolved, resolved),
            "temp_c": float(cur["temp_C"]),
            "feels_c": float(cur.get("FeelsLikeC") or cur["temp_C"]),
            "description": (cur.get("weatherDesc") or [{}])[0].get("value", "—"),
            "humidity": int(cur.get("humidity") or 0),
            "wind_kmph": int(cur.get("windspeedKmph") or 0),
            "today_high": int(today.get("maxtempC") or 0) or None,
            "today_low": int(today.get("mintempC") or 0) or None,
            "tomorrow_high": int(tomorrow.get("maxtempC") or 0) or None,
            "tomorrow_low": int(tomorrow.get("mintempC") or 0) or None,
            "tomorrow_desc": (
                ((tomorrow.get("hourly") or [{}])[4].get("weatherDesc") or [{}])[0].get("value")
                if tomorrow
                else None
            ),
        }
    except Exception:
        return None


def format_weather_reply(data: dict) -> str:
    icon = _weather_emoji(data["description"], data["temp_c"])
    lines = [
        f"{icon} Погода в {data['city_label']} (сейчас):",
        "",
        f"🌡 {data['temp_c']}°C (ощущается {data['feels_c']}°C)",
        f"☁️ {data['description']}",
        f"💨 Ветер {data['wind_kmph']} км/ч",
        f"💧 Влажность {data['humidity']}%",
    ]
    if data.get("today_high") is not None and data.get("today_low") is not None:
        lines.append(f"📅 Сегодня: {data['today_low']}°…{data['today_high']}°C")
    if data.get("tomorrow_high") and data.get("tomorrow_desc"):
        lines.append(
            f"📅 Завтра: {data['tomorrow_low']}°…{data['tomorrow_high']}°C, {data['tomorrow_desc']}"
        )
    return "\n".join(lines)


async def resolve_weather_from_query(text: str) -> str | None:
    if not looks_like_weather_query(text):
        return None
    city = parse_weather_location(text)
    data = await fetch_weather(city)
    return format_weather_reply(data) if data else None