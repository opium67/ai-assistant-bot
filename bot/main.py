from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode

from bot.config import DATA_DIR, PROJECT_DIR, TELEGRAM_TOKEN, TIMEZONE
from bot.db import connect, init_db
from bot.handlers import commands, messages
from bot.lock import acquire_lock, release_lock
from bot.services.bootstrap import run_bootstrap
from bot.services.reminder_delivery import process_due_reminders

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(DATA_DIR / "bot.log", encoding="utf-8"),
    ],
)
log = logging.getLogger("bot")

HEARTBEAT_FILE = DATA_DIR / "heartbeat.json"
PID_FILE = DATA_DIR / "bot.pid"


def write_heartbeat() -> None:
    HEARTBEAT_FILE.write_text(
        json.dumps(
            {
                "pid": os.getpid(),
                "at": datetime.now(timezone.utc).isoformat(),
                "runtime": "python",
            }
        ),
        encoding="utf-8",
    )


async def heartbeat_loop() -> None:
    while True:
        write_heartbeat()
        await asyncio.sleep(10)


async def reminder_loop(bot: Bot, conn) -> None:
    while True:
        try:
            sent = await process_due_reminders(bot, conn)
            if sent:
                log.info("Delivered %d reminder(s)", sent)
        except Exception as exc:
            log.warning("Reminder loop error: %s", exc)
        await asyncio.sleep(5)


async def main() -> None:
    acquire_lock()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PID_FILE.write_text(str(os.getpid()), encoding="ascii")

    conn = connect()
    init_db(conn)
    run_bootstrap(conn)

    bot = Bot(
        token=TELEGRAM_TOKEN,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()

    dp["conn"] = conn

    @dp.update.outer_middleware()
    async def inject_conn(handler, event, data):
        data["conn"] = conn
        return await handler(event, data)

    dp.include_router(commands.router)
    dp.include_router(messages.router)

    me = await bot.get_me()
    log.info("Bot @%s started (Python, TZ=%s)", me.username, TIMEZONE)
    log.info("Project: %s", PROJECT_DIR)

    write_heartbeat()
    hb_task = asyncio.create_task(heartbeat_loop())
    rem_task = asyncio.create_task(reminder_loop(bot, conn))

    try:
        await bot.delete_webhook(drop_pending_updates=True)
        await dp.start_polling(bot)
    finally:
        hb_task.cancel()
        rem_task.cancel()
        conn.close()
        release_lock()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        log.info("Stopped by user")
        release_lock()
    except SystemExit:
        release_lock()
        raise