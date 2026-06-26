from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_DIR / "data"
ENV_FILE = PROJECT_DIR / ".env"

load_dotenv(ENV_FILE)


def _require(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required env variable: {name}")
    return value


def _grok_api_key() -> str:
    raw = (os.getenv("GROK_API_KEY") or os.getenv("XAI_API_KEY") or "").strip()
    return raw if raw.startswith("xai-") else ""


def _group_triggers() -> list[str]:
    raw = os.getenv("GROUP_TRIGGER_WORDS", "бот,помощь,задача,алекс")
    return [w.strip().lower() for w in raw.split(",") if w.strip()]


GROK_API_KEY = _grok_api_key()
TELEGRAM_TOKEN = _require("TELEGRAM_BOT_TOKEN")
TIMEZONE = os.getenv("TZ", "Europe/Moscow").strip()
GROK_MODEL = os.getenv("GROK_MODEL", "grok-3-mini").strip()
GROK_CLI_MODEL = os.getenv("GROK_CLI_MODEL", "").strip()
GROUP_TRIGGER_WORDS = _group_triggers()