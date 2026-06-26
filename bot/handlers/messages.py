from __future__ import annotations

import re
import sqlite3

from aiogram import Router
from aiogram.types import Message

from bot.handlers.menu import try_handle_menu_button, try_handle_menu_session
from bot.keyboards import currency_amount_keyboard, main_menu_keyboard
from bot.services.currency_keyboard import (
    decode_pair_session,
    run_pair_conversion,
    try_parse_quick_amount,
)
from bot.services.sessions import get_session
from bot.services.currency import (
    fetch_nbrb_rates,
    format_currency_reply,
    looks_like_currency_query,
    parse_currency_codes,
)
from bot.services.grok_cli import chat_via_subscription
from bot.services.intents import try_handle_intents
from bot.services.memory import get_chat_history, save_message
from bot.services.system_prompt import build_grok_prompt
from bot.services.weather import resolve_weather_from_query

router = Router()


async def _try_calc_pair_amount(
    message: Message,
    conn: sqlite3.Connection,
    text: str,
) -> bool:
    """Сумма после выбора пары валют — всегда конвертация, никогда Grok."""
    if not message.from_user:
        return False
    session = get_session(conn, message.from_user.id)
    if not session or session.mode != "calc":
        return False
    pair = decode_pair_session(session.extra)
    if not pair:
        return False
    amount = try_parse_quick_amount(text)
    if amount is None:
        return False
    thinking = await message.answer("⏳ Считаю...")
    try:
        result = await run_pair_conversion(amount, pair[0], pair[1])
        await thinking.delete()
        await message.answer(result, reply_markup=currency_amount_keyboard())
    except Exception as exc:
        await thinking.edit_text(f"Ошибка конвертации: {exc}")
    return True


async def _grok_reply(
    message: Message,
    conn: sqlite3.Connection,
    text: str,
    *,
    extra_system: str = "",
    allow_web: bool = False,
) -> None:
    user_id = message.from_user.id  # type: ignore[union-attr]
    history = get_chat_history(conn, user_id)
    prompt = build_grok_prompt(
        conn, user_id, text, extra_system=extra_system, history=history
    )
    thinking = await message.answer("⏳ Думаю...")
    try:
        reply = await chat_via_subscription(prompt, allow_web=allow_web)
        await thinking.delete()
        save_message(conn, user_id, "user", text)
        save_message(conn, user_id, "assistant", reply[:4000])
        await message.answer(reply[:4000], reply_markup=main_menu_keyboard())
    except Exception as exc:
        await thinking.edit_text(f"Ошибка: {exc}\n\nПроверь: grok login")


@router.message()
async def on_text(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user or not message.text:
        return
    if message.text.startswith("/"):
        return

    text = message.text.strip()

    if message.chat.type == "private":
        if await try_handle_menu_button(message, conn, text):
            return
        if await try_handle_menu_session(message, conn, text):
            return

        if await _try_calc_pair_amount(message, conn, text):
            return

        if await try_handle_intents(message, conn, text):
            return

        if looks_like_currency_query(text) and not re.search(
            r"\d+\s*(?:pln|byn|eur|usd|rub|злот)", text, re.I
        ):
            codes = parse_currency_codes(text)
            thinking = await message.answer("⏳ Курсы НБРБ...")
            rates = await fetch_nbrb_rates(codes)
            await thinking.delete()
            await message.answer(
                format_currency_reply(rates), reply_markup=main_menu_keyboard()
            )
            return

        weather = await resolve_weather_from_query(text)
        if weather:
            await message.answer(weather, reply_markup=main_menu_keyboard())
            return

        if re.search(r"дайджест|брифинг|сводка", text, re.I):
            from bot.services.digest import build_digest

            thinking = await message.answer("⏳ Собираю дайджест...")
            digest = await build_digest(conn, message.from_user.id)
            await thinking.delete()
            await message.answer(digest, reply_markup=main_menu_keyboard())
            return

        if await _try_calc_pair_amount(message, conn, text):
            return

        await _grok_reply(message, conn, text)
        return

    if re.search(r"дайджест|брифинг", text, re.I):
        from bot.services.digest import build_digest

        digest = await build_digest(conn, message.from_user.id)
        await message.answer(digest)
        return

    if await try_handle_intents(message, conn, text):
        return