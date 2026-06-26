from __future__ import annotations

from aiogram import Router
from aiogram.filters import Command
from aiogram.types import Message

from bot.constants import MENU_TITLE
from bot.data.builtin_knowledge import CAPABILITIES_REPLY
from bot.handlers.menu import show_main_menu
from bot.services import notes, reminders, tasks
from bot.services.digest import build_digest
from bot.services.learning import add_knowledge, build_learning_context, parse_learn_input
from bot.services.sessions import clear_session

router = Router()


@router.message(Command("start"))
async def cmd_start(message: Message, conn) -> None:
    if not message.from_user:
        return
    name = message.from_user.first_name or "друг"
    await show_main_menu(
        message,
        conn,
        f"Привет, {name}! Я Ai Alex — ИИ-ассистент на Grok.\n\n"
        f"Выбери раздел в меню ниже — или напиши запрос.\n"
        f"/help — справка · /menu — открыть меню",
    )


@router.message(Command("menu"))
async def cmd_menu(message: Message, conn) -> None:
    if not message.from_user:
        return
    clear_session(conn, message.from_user.id)
    await show_main_menu(message, conn, MENU_TITLE)


@router.message(Command("help"))
async def cmd_help(message: Message) -> None:
    await message.answer(CAPABILITIES_REPLY, disable_web_page_preview=True)


@router.message(Command("ping"))
async def cmd_ping(message: Message) -> None:
    chat_type = message.chat.type if message.chat else "unknown"
    await message.answer(f"pong! Бот Python в сети. Чат: {chat_type}")


@router.message(Command("tasks"))
async def cmd_tasks(message: Message, conn) -> None:
    if not message.from_user:
        return
    lst = tasks.get_open_tasks(conn, message.from_user.id)
    await message.answer(f"📋 Твои задачи:\n\n{tasks.format_tasks_list(lst)}")


@router.message(Command("reminders"))
async def cmd_reminders(message: Message, conn) -> None:
    if not message.from_user:
        return
    await message.answer(reminders.build_reminders_reply(conn, message.from_user.id))


@router.message(Command("notes"))
async def cmd_notes(message: Message, conn) -> None:
    if not message.from_user:
        return
    lst = notes.list_notes(conn, message.from_user.id)
    await message.answer(f"📝 Заметки:\n\n{notes.format_notes_list(lst)}")


@router.message(Command("digest"))
async def cmd_digest(message: Message, conn) -> None:
    if not message.from_user:
        return
    thinking = await message.answer("⏳ Собираю дайджест...")
    digest = await build_digest(conn, message.from_user.id)
    await thinking.delete()
    await message.answer(digest)


@router.message(Command("learn"))
async def cmd_learn(message: Message, conn) -> None:
    if not message.from_user or not message.text:
        return
    parts = message.text.split(maxsplit=1)
    if len(parts) < 2:
        await message.answer("Формат: /learn факт\nили /learn rule правило")
        return
    category, content = parse_learn_input(parts[1])
    add_knowledge(conn, message.from_user.id, content, category=category)
    await message.answer(f"✅ Запомнил [{category}]:\n{content}")


@router.message(Command("knowledge"))
async def cmd_knowledge(message: Message, conn) -> None:
    if not message.from_user:
        return
    ctx = build_learning_context(conn, message.from_user.id)
    await message.answer(ctx[:4000] if ctx else "База знаний пуста. /learn или «запомни ...»")