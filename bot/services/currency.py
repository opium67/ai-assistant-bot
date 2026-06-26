from __future__ import annotations

from dataclasses import dataclass

import httpx

USER_AGENT = "GrandisGroupBot/1.0 (Telegram assistant)"


@dataclass
class CurrencyRate:
    code: str
    name: str
    scale: int
    rate: float
    date: str


def looks_like_currency_query(text: str) -> bool:
    t = text.lower()
    if any(
        k in t
        for k in (
            "курс",
            "доллар",
            "евро",
            "usd",
            "eur",
            "рубл",
            "валют",
            "злот",
            "pln",
            "byn",
            "zł",
            "zlot",
            "dolar",
            "euro",
            "convert",
            "przelicz",
            "kurs",
            "walut",
        )
    ):
        return True
    return False


def parse_currency_codes(text: str) -> list[str]:
    t = text.lower()
    codes: list[str] = []
    if any(k in t for k in ("usd", "доллар", "$")):
        codes.append("USD")
    if any(k in t for k in ("eur", "евро", "€")):
        codes.append("EUR")
    if any(k in t for k in ("rub", "российск", "рубл")):
        codes.append("RUB")
    if any(k in t for k in ("pln", "злот", "zł", "zlot")):
        codes.append("PLN")
    if any(k in t for k in ("byn", "белорус", "бел")):
        codes.append("BYN")
    if not codes:
        codes = ["USD", "EUR", "PLN"] if any(k in t for k in ("курс", "валют")) else ["USD"]
    return list(dict.fromkeys(codes))


async def fetch_nbrb_rates(codes: list[str]) -> list[CurrencyRate]:
    rates: list[CurrencyRate] = []
    async with httpx.AsyncClient(timeout=8.0) as client:
        for code in codes:
            if code == "BYN":
                continue
            try:
                res = await client.get(
                    f"https://www.nbrb.by/api/exrates/rates/{code}?parammode=2",
                    headers={"User-Agent": USER_AGENT},
                )
                if res.status_code != 200:
                    continue
                data = res.json()
                if not data.get("Cur_OfficialRate"):
                    continue
                rates.append(
                    CurrencyRate(
                        code=data.get("Cur_Abbreviation", code),
                        name=data.get("Cur_OfficialName", code),
                        scale=int(data.get("Cur_Scale") or 1),
                        rate=float(data["Cur_OfficialRate"]),
                        date=(data.get("Date") or "")[:10],
                    )
                )
            except Exception:
                continue
    return rates


def format_currency_reply(rates: list[CurrencyRate]) -> str:
    if not rates:
        return "Не удалось получить курс НБРБ. Попробуй позже."
    lines = ["💱 Официальный курс НБРБ (Беларусь):", ""]
    for r in rates:
        unit = r.code if r.scale == 1 else f"{r.scale} {r.code}"
        lines.append(f"• {r.name}: {r.rate} BYN за {unit}")
    lines.extend(["", f"📅 На {rates[0].date}"])
    return "\n".join(lines)