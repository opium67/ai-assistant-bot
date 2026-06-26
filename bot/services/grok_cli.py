from __future__ import annotations

import asyncio
import os
import re
import subprocess
from pathlib import Path

from bot.config import GROK_CLI_MODEL, PROJECT_DIR

AUTH_PATH = Path.home() / ".grok" / "auth.json"


def has_subscription_auth() -> bool:
    return AUTH_PATH.exists()


def _clean_output(stdout: str) -> str:
    text = stdout.strip()
    text = re.sub(r"^Thinking\.\.\.\s*", "", text, flags=re.I)
    return text.strip()


async def chat_via_subscription(
    prompt: str,
    *,
    allow_web: bool = False,
    system_context: str | None = None,
) -> str:
    if system_context:
        prompt = f"{system_context}\n\n---\n\n{prompt}"
    if not has_subscription_auth():
        raise RuntimeError("Нет входа в Grok. Выполни в терминале: grok login")

    args = [
        "grok",
        "-p",
        prompt,
        "--output-format",
        "plain",
        "--max-turns",
        "1",
        "--disallowed-tools",
        "Bash,Read,Write,Edit,Search,Task,SpawnSubagent"
        if allow_web
        else "Bash,Read,Write,Edit,Search,WebSearch,WebFetch,Task,SpawnSubagent",
    ]
    if GROK_CLI_MODEL:
        args.extend(["-m", GROK_CLI_MODEL])

    env = os.environ.copy()
    env.pop("XAI_API_KEY", None)
    env.pop("GROK_API_KEY", None)

    def run() -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            args,
            cwd=str(PROJECT_DIR),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
            check=False,
        )

    proc = await asyncio.to_thread(run)
    reply = _clean_output(proc.stdout)
    if reply:
        return reply
    raise RuntimeError(proc.stderr.strip() or f"Grok CLI ошибка (код {proc.returncode})")