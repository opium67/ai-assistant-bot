from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

TranslateTarget = Literal["ru", "pl", "en"]

TARGET_LABELS: dict[TranslateTarget, str] = {
    "ru": "русский",
    "pl": "польский",
    "en": "английский",
}

TARGET_PREFIXES: list[tuple[TranslateTarget, re.Pattern[str]]] = [
    (
        "en",
        re.compile(
            r"^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?"
            r"(?:английск(?:ий|ого|ую)|po\s+angielsku|to\s+english|in\s+english)\s*[:-—]?\s*",
            re.I,
        ),
    ),
    (
        "pl",
        re.compile(
            r"^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?"
            r"(?:польск(?:ий|ого|ую)|po\s+polsku|na\s+polski)\s*[:-—]?\s*",
            re.I,
        ),
    ),
    (
        "ru",
        re.compile(
            r"^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?"
            r"(?:русск(?:ий|ого|ую)|po\s+rosyjsku)\s*[:-—]?\s*",
            re.I,
        ),
    ),
]

GENERIC_PREFIX = re.compile(r"^(?:переведи|translate|przetłumacz|tłumacz)\s*[:-—]?\s*", re.I)


@dataclass
class TranslateRequest:
    text: str
    target: TranslateTarget
    target_label: str


def parse_translate_request(raw: str) -> TranslateRequest:
    trimmed = raw.strip()
    target: TranslateTarget = "ru"
    body = trimmed

    for t, pattern in TARGET_PREFIXES:
        if pattern.search(body):
            target = t
            body = pattern.sub("", body).strip()
            break

    if body == trimmed:
        body = GENERIC_PREFIX.sub("", trimmed).strip() or trimmed

    return TranslateRequest(text=body, target=target, target_label=TARGET_LABELS[target])


def build_translate_prompt(request: TranslateRequest) -> str:
    return (
        f"Переведи текст на {request.target_label} язык. "
        f"Дай только перевод, без пояснений и кавычек:\n\n{request.text}"
    )


def format_translate_reply(request: TranslateRequest, translation: str) -> str:
    return f"🌐 Перевод ({request.target_label}):\n\n{translation.strip()}"