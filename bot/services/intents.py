from __future__ import annotations

import sqlite3

from aiogram.types import Message

from bot.config import TIMEZONE
from bot.keyboards import main_menu_keyboard
from bot.services import notes as notes_svc
from bot.services import reminders, tasks
from bot.services.currency_converter import handle_currency_conversion_text
from bot.services.datetime_info import datetime_reply, looks_like_datetime_query
from bot.services.learning import add_knowledge, try_parse_teach


async def try_handle_intents(message: Message, conn: sqlite3.Connection, text: str) -> bool:
    if not message.from_user:
        return False
    user_id = message.from_user.id
    trimmed = text.strip()

    teach = try_parse_teach(trimmed)
    if teach:
        add_knowledge(conn, user_id, teach)
        await message.answer(f"✅ Запомнил:\n{teach}", reply_markup=main_menu_keyboard())
        return True

    if looks_like_datetime_query(trimmed):
        await message.answer(datetime_reply(), reply_markup=main_menu_keyboard())
        return True

    if reminders.looks_like_list_reminders(trimmed):
        await message.answer(
            reminders.build_reminders_reply(conn, user_id),
            reply_markup=main_menu_keyboard(),
        )
        return True

    if reminders.looks_like_reminder_intent(trimmed):
        parsed = reminders.try_parse_reminder(trimmed)
        if parsed:
            body, when = parsed
            r = reminders.add_reminder(conn, user_id, body, when, message.chat.id)
            when_str = when.strftime("%d.%m %H:%M")
            await message.answer(
                f"✅ Напоминание #{r['id']} на {when_str}:\n{body}",
                reply_markup=main_menu_keyboard(),
            )
            return True

    delete_rid = re_delete_reminder(trimmed)
    if delete_rid:
        ok = reminders.delete_reminder(conn, user_id, delete_rid)
        await message.answer(
            f"🗑 Напоминание #{delete_rid} {'удалено' if ok else 'не найдено'}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    task_text = tasks.try_parse_add_task(trimmed)
    if task_text:
        t = tasks.add_task(conn, user_id, task_text)
        await message.answer(
            f"✅ Задача #{t['id']} добавлена:\n{t['text']}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    if re.match_tasks_list(trimmed):
        lst = tasks.get_open_tasks(conn, user_id)
        await message.answer(
            f"📋 Твои задачи:\n\n{tasks.format_tasks_list(lst)}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    done_id = tasks.try_parse_done_task(trimmed)
    if done_id:
        ok = tasks.complete_task(conn, user_id, done_id)
        await message.answer(
            f"{'✅' if ok else '❌'} Задача #{done_id} {'выполнена' if ok else 'не найдена'}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    del_tid = tasks.try_parse_delete_task(trimmed)
    if del_tid:
        ok = tasks.delete_task(conn, user_id, del_tid)
        await message.answer(
            f"🗑 Задача #{del_tid} {'удалена' if ok else 'не найдена'}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    if _looks_like_notes_list(trimmed):
        lst = notes_svc.list_notes(conn, user_id)
        await message.answer(
            f"📝 Твои заметки:\n\n{notes_svc.format_notes_list(lst)}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    del_nid = _try_parse_delete_note(trimmed)
    if del_nid:
        ok = notes_svc.delete_note(conn, user_id, del_nid)
        await message.answer(
            f"🗑 Заметка #{del_nid} {'удалена' if ok else 'не найдена'}",
            reply_markup=main_menu_keyboard(),
        )
        return True

    if _looks_like_add_note(trimmed):
        body = _parse_note_body(trimmed)
        if body:
            n = notes_svc.add_note(conn, user_id, body)
            await message.answer(
                f"✅ Заметка #{n['id']} сохранена:\n{n['text'][:500]}",
                reply_markup=main_menu_keyboard(),
            )
            return True

    converted = await handle_currency_conversion_text(trimmed)
    if converted:
        await message.answer(converted, reply_markup=main_menu_keyboard())
        return True

    return False


import re


def re_delete_reminder(text: str) -> int | None:
    m = re.match(r"^(?:удали|отмени)\s+напоминание\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None


def re_match_tasks_list(text: str) -> bool:
    return bool(re.search(r"мои\s+задач|список\s+задач|^задачи$", text.strip(), re.I))


def _looks_like_notes_list(text: str) -> bool:
    return bool(re.search(r"мои\s+заметк|список\s+замет|^заметки$", text.strip(), re.I))


def _looks_like_add_note(text: str) -> bool:
    return bool(re.match(r"^(?:заметка|добавь\s+заметку)\s*[:—-]\s*.+", text.strip(), re.I))


def _parse_note_body(text: str) -> str | None:
    m = re.match(r"^(?:заметка|добавь\s+заметку)\s*[:—-]\s*(.+)$", text.strip(), re.I)
    return m.group(1).strip() if m else None


def _try_parse_delete_note(text: str) -> int | None:
    m = re.match(r"^(?:удали|отмени)\s+заметк[уи]?\s*#?(\d+)$", text.strip(), re.I)
    return int(m.group(1)) if m else None