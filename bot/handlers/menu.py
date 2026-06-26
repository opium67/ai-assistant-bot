from __future__ import annotations

import sqlite3

from aiogram.types import Message

from bot.constants import ALL_MENU_LABELS, CALC_AUX, MENU_BUTTONS, MENU_TITLE
from bot.data.builtin_knowledge import IKEA_SEARCH_PROMPT
from bot.keyboards import (
    calc_math_keyboard,
    currency_amount_keyboard,
    currency_pairs_keyboard,
    hide_keyboard,
    main_menu_keyboard,
    notes_section_keyboard,
    reminders_section_keyboard,
    section_keyboard,
    tasks_section_keyboard,
)
from bot.services import notes, reminders, tasks
from bot.services.calculator import calculate_expression, try_parse_calculation
from bot.services.currency_converter import handle_currency_conversion_text
from bot.services.currency_keyboard import (
    calc_intro_text,
    decode_pair_session,
    encode_pair_session,
    fetch_all_rates_reply,
    math_mode_text,
    pair_prompt_text,
    parse_pair_button,
    run_pair_conversion,
    try_parse_quick_amount,
)
from bot.services.digest import build_digest
from bot.services.grok_cli import chat_via_subscription
from bot.services.memory import get_chat_history, save_message
from bot.services.sessions import clear_session, get_session, set_session
from bot.services.system_prompt import build_grok_prompt
from bot.services.translator import (
    build_translate_prompt,
    format_translate_reply,
    parse_translate_request,
)


async def show_main_menu(message: Message, conn: sqlite3.Connection, text: str | None = None) -> None:
    name = message.from_user.first_name if message.from_user else "друг"
    body = text or f"{MENU_TITLE}\n\nПривет, {name}! Выбери раздел кнопкой ниже."
    await message.answer(body, reply_markup=main_menu_keyboard(), disable_web_page_preview=True)


async def handle_calc(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    set_session(conn, message.from_user.id, "calc", None)
    await message.answer(calc_intro_text(), reply_markup=currency_pairs_keyboard())


async def handle_translate(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    set_session(conn, message.from_user.id, "translate")
    await message.answer(
        "🌐 Переводчик текста\n\n"
        "Пришли фразу — переведу на нужный язык.\n"
        "По умолчанию — на русский.\n\n"
        "Примеры:\n"
        "• Dzień dobry, jak się masz?\n"
        "• на английский: Привет!\n"
        "• na polski: Good morning",
        reply_markup=section_keyboard(),
    )


async def handle_tasks(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    user_id = message.from_user.id
    set_session(conn, user_id, "task_add")
    lst = tasks.get_open_tasks(conn, user_id)
    body = f"📋 Задачи\n\n{tasks.format_tasks_list(lst)}\n\nНапиши задачу или «добавь задачу: ...»"
    await message.answer(body, reply_markup=tasks_section_keyboard())


async def handle_reminders(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    user_id = message.from_user.id
    set_session(conn, user_id, "remind_add")
    body = reminders.build_reminders_reply(conn, user_id)
    body += "\n\nНапиши: «напомни завтра в 10:00 ...» или «через 30 мин ...»"
    await message.answer(body, reply_markup=reminders_section_keyboard())


async def handle_notes(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    user_id = message.from_user.id
    set_session(conn, user_id, "note_add")
    lst = notes.list_notes(conn, user_id)
    body = f"📝 Заметки\n\n{notes.format_notes_list(lst)}\n\nНапиши текст заметки одним сообщением."
    await message.answer(body, reply_markup=notes_section_keyboard())


async def handle_digest(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    thinking = await message.answer("⏳ Собираю дайджест...")
    digest = await build_digest(conn, message.from_user.id)
    await thinking.delete()
    await message.answer(digest, reply_markup=section_keyboard())


async def handle_ikea(message: Message, conn: sqlite3.Connection) -> None:
    if not message.from_user:
        return
    set_session(conn, message.from_user.id, "ikea")
    await message.answer(
        "🔍 Поиск ИКЕА (ikea.com/pl)\n\n"
        "Пришли ссылку, артикул или вопрос — подскажу серии, текст для клиента.\n"
        "Точную цену считает менеджер.",
        reply_markup=section_keyboard(),
    )


def _is_back(text: str) -> bool:
    return text == MENU_BUTTONS["BACK"] or text.lower() in {"меню", "назад", "отмена"}


def _is_hide(text: str) -> bool:
    return text == MENU_BUTTONS["HIDE"] or text.lower() in {"скрыть", "закрыть", "убрать кнопки"}


async def try_handle_menu_button(message: Message, conn: sqlite3.Connection, text: str) -> bool:
    if not message.from_user or message.chat.type != "private":
        return False

    trimmed = text.strip()

    if _is_hide(trimmed):
        clear_session(conn, message.from_user.id)
        await message.answer(
            "Клавиатура скрыта. /menu — открыть снова.",
            reply_markup=hide_keyboard(),
        )
        return True

    if _is_back(trimmed):
        clear_session(conn, message.from_user.id)
        await show_main_menu(message, conn, MENU_TITLE)
        return True

    if trimmed.lower() == "калькулятор":
        await handle_calc(message, conn)
        return True

    handlers = {
        MENU_BUTTONS.IKEA: lambda: handle_ikea(message, conn),
        MENU_BUTTONS.CALC: lambda: handle_calc(message, conn),
        MENU_BUTTONS.TRANSLATE: lambda: handle_translate(message, conn),
        MENU_BUTTONS.DIGEST: lambda: handle_digest(message, conn),
        MENU_BUTTONS.TASKS: lambda: handle_tasks(message, conn),
        MENU_BUTTONS.REMINDERS: lambda: handle_reminders(message, conn),
        MENU_BUTTONS.NOTES: lambda: handle_notes(message, conn),
        MENU_BUTTONS.PEOPLE: lambda: show_main_menu(
            message, conn, "👥 Пользователи — напиши @username или «запомни про @user ...»"
        ),
        MENU_BUTTONS.ADD_TASK: lambda: handle_tasks(message, conn),
        MENU_BUTTONS.ADD_REMINDER: lambda: handle_reminders(message, conn),
        MENU_BUTTONS.ADD_NOTE: lambda: handle_notes(message, conn),
        MENU_BUTTONS.REFRESH_DIGEST: lambda: handle_digest(message, conn),
    }

    if trimmed in handlers:
        await handlers[trimmed]()
        return True

    return False


async def try_handle_menu_session(message: Message, conn: sqlite3.Connection, text: str) -> bool:
    if not message.from_user or message.chat.type != "private":
        return False

    session = get_session(conn, message.from_user.id)
    if not session:
        return False

    trimmed = text.strip()
    user_id = message.from_user.id

    if _is_hide(trimmed):
        clear_session(conn, user_id)
        await message.answer("Клавиатура скрыта. /menu — открыть.", reply_markup=hide_keyboard())
        return True

    if _is_back(trimmed):
        clear_session(conn, user_id)
        await show_main_menu(message, conn, MENU_TITLE)
        return True

    if session.mode == "calc":
        return await _handle_calc_session(message, conn, trimmed, session.extra)

    if session.mode == "translate":
        return await _handle_translate_session(message, conn, trimmed)

    if session.mode == "task_add":
        return await _handle_task_session(message, conn, trimmed)

    if session.mode == "remind_add":
        return await _handle_reminder_session(message, conn, trimmed)

    if session.mode == "note_add":
        return await _handle_note_session(message, conn, trimmed)

    if session.mode == "ikea":
        return await _handle_ikea_session(message, conn, trimmed)

    return False


async def _handle_task_session(message: Message, conn: sqlite3.Connection, trimmed: str) -> bool:
    user_id = message.from_user.id  # type: ignore[union-attr]

    if trimmed == MENU_BUTTONS["ADD_TASK"]:
        await message.answer("Напиши задачу текстом или «добавь задачу: ...»", reply_markup=tasks_section_keyboard())
        return True

    task_text = tasks.try_parse_add_task(trimmed)
    if not task_text and len(trimmed) > 2 and not trimmed.startswith("готово") and not trimmed.startswith("удали"):
        task_text = trimmed

    if task_text:
        t = tasks.add_task(conn, user_id, task_text)
        await message.answer(
            f"✅ Задача #{t['id']} добавлена:\n{t['text']}",
            reply_markup=tasks_section_keyboard(),
        )
        return True

    done_id = tasks.try_parse_done_task(trimmed)
    if done_id:
        ok = tasks.complete_task(conn, user_id, done_id)
        await message.answer(
            f"{'✅' if ok else '❌'} Задача #{done_id} {'выполнена' if ok else 'не найдена'}",
            reply_markup=tasks_section_keyboard(),
        )
        return True

    del_tid = tasks.try_parse_delete_task(trimmed)
    if del_tid:
        ok = tasks.delete_task(conn, user_id, del_tid)
        await message.answer(
            f"🗑 Задача #{del_tid} {'удалена' if ok else 'не найдена'}",
            reply_markup=tasks_section_keyboard(),
        )
        return True

    lst = tasks.get_open_tasks(conn, user_id)
    await message.answer(
        f"📋 Задачи:\n\n{tasks.format_tasks_list(lst)}",
        reply_markup=tasks_section_keyboard(),
    )
    return True


async def _handle_reminder_session(message: Message, conn: sqlite3.Connection, trimmed: str) -> bool:
    user_id = message.from_user.id  # type: ignore[union-attr]

    if reminders.looks_like_reminder_intent(trimmed):
        parsed = reminders.try_parse_reminder(trimmed)
        if parsed:
            body, when = parsed
            r = reminders.add_reminder(conn, user_id, body, when, message.chat.id)
            when_str = when.strftime("%d.%m %H:%M")
            await message.answer(
                f"✅ Напоминание #{r['id']} на {when_str}:\n{body}",
                reply_markup=reminders_section_keyboard(),
            )
            return True

    delete_rid = _delete_reminder_id(trimmed)
    if delete_rid:
        ok = reminders.delete_reminder(conn, user_id, delete_rid)
        await message.answer(
            f"🗑 Напоминание #{delete_rid} {'удалено' if ok else 'не найдено'}",
            reply_markup=reminders_section_keyboard(),
        )
        return True

    await message.answer(
        reminders.build_reminders_reply(conn, user_id),
        reply_markup=reminders_section_keyboard(),
    )
    return True


async def _handle_note_session(message: Message, conn: sqlite3.Connection, trimmed: str) -> bool:
    user_id = message.from_user.id  # type: ignore[union-attr]

    if trimmed == MENU_BUTTONS["DEL_NOTE"]:
        lst = notes.list_notes(conn, user_id)
        await message.answer(
            f"Укажи номер: «удали заметку N»\n\n{notes.format_notes_list(lst)}",
            reply_markup=notes_section_keyboard(),
        )
        return True

    del_nid = _delete_note_id(trimmed)
    if del_nid:
        ok = notes.delete_note(conn, user_id, del_nid)
        await message.answer(
            f"🗑 Заметка #{del_nid} {'удалена' if ok else 'не найдена'}",
            reply_markup=notes_section_keyboard(),
        )
        return True

    if trimmed:
        n = notes.add_note(conn, user_id, trimmed)
        await message.answer(
            f"✅ Заметка #{n['id']} сохранена:\n{n['text'][:500]}",
            reply_markup=notes_section_keyboard(),
        )
        return True

    lst = notes.list_notes(conn, user_id)
    await message.answer(
        f"📝 Заметки:\n\n{notes.format_notes_list(lst)}",
        reply_markup=notes_section_keyboard(),
    )
    return True


async def _handle_ikea_session(message: Message, conn: sqlite3.Connection, trimmed: str) -> bool:
    user_id = message.from_user.id  # type: ignore[union-attr]
    history = get_chat_history(conn, user_id)
    prompt = build_grok_prompt(
        conn, user_id, trimmed, extra_system=IKEA_SEARCH_PROMPT, history=history
    )
    thinking = await message.answer("🔍 Ищу по IKEA PL...")
    try:
        reply = await chat_via_subscription(prompt, allow_web=True)
        await thinking.delete()
        save_message(conn, user_id, "user", trimmed)
        save_message(conn, user_id, "assistant", reply[:4000])
        await message.answer(reply[:4000], reply_markup=section_keyboard())
    except Exception as exc:
        await thinking.edit_text(f"Ошибка Grok: {exc}")
    return True


async def _handle_calc_session(
    message: Message,
    conn: sqlite3.Connection,
    trimmed: str,
    extra: str | None,
) -> bool:
    if trimmed == CALC_AUX["RATES"]:
        thinking = await message.answer("⏳ Загружаю курсы...")
        rates_text = await fetch_all_rates_reply()
        await thinking.delete()
        pair = decode_pair_session(extra)
        kb = currency_amount_keyboard() if pair else currency_pairs_keyboard()
        await message.answer(rates_text, reply_markup=kb)
        return True

    if trimmed == CALC_AUX["PAIRS"]:
        set_session(conn, message.from_user.id, "calc", None)
        await message.answer(calc_intro_text(), reply_markup=currency_pairs_keyboard())
        return True

    if trimmed == CALC_AUX["MATH"]:
        set_session(conn, message.from_user.id, "calc", "math")
        await message.answer(math_mode_text(), reply_markup=calc_math_keyboard())
        return True

    pair_btn = parse_pair_button(trimmed)
    if pair_btn:
        from_c, to_c = pair_btn
        set_session(conn, message.from_user.id, "calc", encode_pair_session(from_c, to_c))
        await message.answer(pair_prompt_text(from_c, to_c), reply_markup=currency_amount_keyboard())
        return True

    active = decode_pair_session(extra)
    if active:
        amount = try_parse_quick_amount(trimmed)
        if amount:
            thinking = await message.answer("⏳ Считаю...")
            text = await run_pair_conversion(amount, active[0], active[1])
            await thinking.delete()
            await message.answer(text, reply_markup=currency_amount_keyboard())
            return True

    converted = await handle_currency_conversion_text(trimmed)
    if converted:
        kb = currency_amount_keyboard() if active else currency_pairs_keyboard()
        await message.answer(converted, reply_markup=kb)
        return True

    if extra == "math" or try_parse_calculation(trimmed):
        expr = try_parse_calculation(trimmed) or trimmed
        ok, result = calculate_expression(expr)
        await message.answer(
            result if ok else result + "\n\n💱 Сменить пару — к валютам.",
            reply_markup=calc_math_keyboard(),
        )
        return True

    await message.answer(
        pair_prompt_text(active[0], active[1]) if active else calc_intro_text(),
        reply_markup=currency_amount_keyboard() if active else currency_pairs_keyboard(),
    )
    return True


async def _handle_translate_session(message: Message, conn: sqlite3.Connection, trimmed: str) -> bool:
    if not trimmed:
        await message.answer("Пришли текст для перевода.", reply_markup=section_keyboard())
        return True

    request = parse_translate_request(trimmed)
    thinking = await message.answer("🌐 Перевожу...")
    try:
        translation = await chat_via_subscription(build_translate_prompt(request))
        await thinking.delete()
        await message.answer(format_translate_reply(request, translation), reply_markup=section_keyboard())
    except Exception as exc:
        await thinking.edit_text(f"Ошибка перевода: {exc}")
    return True


def _delete_reminder_id(text: str) -> int | None:
    import re

    m = re.match(r"^(?:удали|отмени)\s+напоминание\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None


def _delete_note_id(text: str) -> int | None:
    import re

    m = re.match(r"^(?:удали|отмени)\s+заметк[уи]?\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None


def is_menu_label(text: str) -> bool:
    return text.strip() in ALL_MENU_LABELS