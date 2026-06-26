from __future__ import annotations

import re

from bot.constants import CALC_AUX
from bot.services.currency import fetch_nbrb_rates, format_currency_reply
from bot.services.currency_converter import CurrencyCode, convert_currency

DISPLAY: dict[CurrencyCode, str] = {
    "PLN": "PL",
    "BYN": "BEL",
    "USD": "USD",
    "EUR": "EUR",
    "RUB": "RUB",
}

TOKEN_TO_CODE: dict[str, CurrencyCode] = {
    "pl": "PLN",
    "pln": "PLN",
    "bel": "BYN",
    "byn": "BYN",
    "usd": "USD",
    "eur": "EUR",
    "rub": "RUB",
}

PAIR_DEFINITIONS: list[tuple[CurrencyCode, CurrencyCode]] = [
    ("PLN", "BYN"),
    ("BYN", "PLN"),
    ("USD", "BYN"),
    ("BYN", "USD"),
    ("EUR", "BYN"),
    ("BYN", "EUR"),
    ("RUB", "BYN"),
    ("BYN", "RUB"),
    ("PLN", "USD"),
    ("USD", "PLN"),
    ("PLN", "EUR"),
    ("EUR", "PLN"),
    ("PLN", "RUB"),
    ("RUB", "PLN"),
    ("EUR", "USD"),
    ("USD", "EUR"),
    ("EUR", "RUB"),
    ("RUB", "EUR"),
]

PAIR_LABELS: dict[str, tuple[CurrencyCode, CurrencyCode]] = {}


def format_pair_button(from_code: CurrencyCode, to_code: CurrencyCode) -> str:
    return f"{DISPLAY[from_code]}→{DISPLAY[to_code]}"


for f, t in PAIR_DEFINITIONS:
    PAIR_LABELS[format_pair_button(f, t)] = (f, t)


def parse_pair_button(text: str) -> tuple[CurrencyCode, CurrencyCode] | None:
    trimmed = text.strip()
    if trimmed in PAIR_LABELS:
        return PAIR_LABELS[trimmed]
    m = re.match(r"^([a-z]{2,3})\s*[-→]\s*([a-z]{2,3})$", trimmed, re.I)
    if not m:
        return None
    from_c = TOKEN_TO_CODE.get(m.group(1).lower())
    to_c = TOKEN_TO_CODE.get(m.group(2).lower())
    if not from_c or not to_c or from_c == to_c:
        return None
    return from_c, to_c


def encode_pair_session(from_code: CurrencyCode, to_code: CurrencyCode) -> str:
    return f"pair:{from_code}:{to_code}"


def decode_pair_session(extra: str | None) -> tuple[CurrencyCode, CurrencyCode] | None:
    if not extra or not extra.startswith("pair:"):
        return None
    parts = extra.split(":")
    if len(parts) != 3:
        return None
    _, from_c, to_c = parts
    if from_c not in DISPLAY or to_c not in DISPLAY:
        return None
    return from_c, to_c  # type: ignore[return-value]


def calc_intro_text() -> str:
    return (
        "💱 Калькулятор валют\n\n"
        "1️⃣ Выбери пару кнопкой (PL→BEL, EUR→RUB…)\n"
        "2️⃣ Введи сумму числом или нажми 100 / 500\n\n"
        "Курс — НБРБ (Беларусь)."
    )


def pair_prompt_text(from_code: CurrencyCode, to_code: CurrencyCode) -> str:
    return (
        f"💱 {DISPLAY[from_code]} → {DISPLAY[to_code]}\n\n"
        f"Введи сумму в {DISPLAY[from_code]} или выбери быструю кнопку ниже."
    )


def math_mode_text() -> str:
    return (
        "🔢 Математика\n\n"
        "Примеры:\n"
        "• 1500 * 1.2 + 200\n"
        "• посчитай 1200 + 15%\n\n"
        "💱 Сменить пару — вернуться к валютам."
    )


def try_parse_quick_amount(text: str) -> float | None:
    cleaned = re.sub(r"[^\d.,]", "", text.strip())
    if not cleaned:
        return None
    try:
        n = float(cleaned.replace(",", "."))
        return n if n > 0 else None
    except ValueError:
        return None


async def run_pair_conversion(amount: float, from_code: CurrencyCode, to_code: CurrencyCode) -> str:
    ok, msg = await convert_currency(amount, from_code, to_code)
    return msg


async def fetch_all_rates_reply() -> str:
    rates = await fetch_nbrb_rates(["USD", "EUR", "PLN", "RUB"])
    return format_currency_reply(rates)