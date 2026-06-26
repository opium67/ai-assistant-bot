from __future__ import annotations

import re
from typing import Literal

from bot.services.currency import CurrencyRate, fetch_nbrb_rates

CurrencyCode = Literal["BYN", "PLN", "USD", "EUR", "RUB"]

WORD_TO_CODE: dict[str, CurrencyCode] = {
    "byn": "BYN",
    "bel": "BYN",
    "pln": "PLN",
    "pl": "PLN",
    "usd": "USD",
    "eur": "EUR",
    "rub": "RUB",
    "злотый": "PLN",
    "злотых": "PLN",
    "доллар": "USD",
    "евро": "EUR",
    "рубль": "RUB",
}


def resolve_currency_token(token: str) -> CurrencyCode | None:
    t = token.strip().lower().strip(".,!?")
    if t in WORD_TO_CODE:
        return WORD_TO_CODE[t]
    for code in ("PLN", "BYN", "USD", "EUR", "RUB"):
        if code.lower() in t or t in code.lower():
            return code  # type: ignore[return-value]
    return None


def _byn_per_unit(rate: CurrencyRate) -> float:
    return rate.rate / (rate.scale or 1)


def _format_money(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    return f"{value:.4f}".rstrip("0").rstrip(".")


async def convert_currency(amount: float, from_code: CurrencyCode, to_code: CurrencyCode) -> tuple[bool, str]:
    if from_code == to_code:
        return True, f"{_format_money(amount)} {from_code} = {_format_money(amount)} {to_code}"

    codes = list({c for c in (from_code, to_code) if c != "BYN"})
    rates = await fetch_nbrb_rates(codes)
    rate_map = {r.code: r for r in rates}

    if from_code == "BYN":
        amount_byn = amount
    else:
        from_rate = rate_map.get(from_code)
        if not from_rate:
            return False, f"Не удалось получить курс {from_code} с НБРБ."
        amount_byn = amount * _byn_per_unit(from_rate)

    if to_code == "BYN":
        result = amount_byn
    else:
        to_rate = rate_map.get(to_code)
        if not to_rate:
            return False, f"Не удалось получить курс {to_code} с НБРБ."
        result = amount_byn / _byn_per_unit(to_rate)

    date = rates[0].date if rates else ""
    lines = [
        "💱 Калькулятор валют (курс НБРБ):",
        "",
        f"{_format_money(amount)} {from_code} = {_format_money(result)} {to_code}",
        "",
        f"📅 Курс на {date}",
    ]

    from_info = rate_map.get(from_code) if from_code != "BYN" else None
    to_info = rate_map.get(to_code) if to_code != "BYN" else None
    if from_info:
        unit = from_code if from_info.scale == 1 else f"{from_info.scale} {from_code}"
        lines.append(f"• {unit} = {from_info.rate} BYN")
    if to_info:
        unit = to_code if to_info.scale == 1 else f"{to_info.scale} {to_code}"
        lines.append(f"• {unit} = {to_info.rate} BYN")
    if from_info and to_info:
        cross = _byn_per_unit(from_info) / _byn_per_unit(to_info)
        lines.extend(["", f"↔️ 1 {from_code} ≈ {_format_money(cross)} {to_code}"])
    lines.extend(["", "Источник: НБРБ (Беларусь)."])
    return True, "\n".join(lines)


_CONNECTOR = r"(?:в|to|na|w|we|→|->)"
_TOKEN = r"[a-zA-Zа-яА-ЯёЁłŁzł$€]+"


async def handle_currency_conversion_text(text: str) -> str | None:
    t = text.strip()
    patterns = [
        rf"(\d+(?:[.,]\d+)?)\s*({_TOKEN})\s*{_CONNECTOR}\s*({_TOKEN})",
        rf"(?:convert|przelicz|конвертируй)\s+(\d+(?:[.,]\d+)?)\s*({_TOKEN})\s*{_CONNECTOR}\s*({_TOKEN})",
    ]
    for pattern in patterns:
        m = re.search(pattern, t, re.I)
        if not m:
            continue
        amount = float(m.group(1).replace(",", "."))
        from_c = resolve_currency_token(m.group(2))
        to_c = resolve_currency_token(m.group(3))
        if amount > 0 and from_c and to_c and from_c != to_c:
            ok, msg = await convert_currency(amount, from_c, to_c)
            return msg
    return None