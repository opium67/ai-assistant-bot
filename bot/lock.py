from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from bot.config import DATA_DIR

LOCK_PATH = DATA_DIR / "bot.lock"


def _is_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if sys.platform == "win32":
        try:
            out = subprocess.check_output(
                ["tasklist", "/FI", f"PID eq {pid}", "/NH"],
                text=True,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            return str(pid) in out
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def acquire_lock() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if LOCK_PATH.exists():
        try:
            pid = int(LOCK_PATH.read_text(encoding="utf-8").strip())
        except ValueError:
            pid = 0
        if _is_alive(pid):
            raise SystemExit(
                f"Bot already running (PID {pid}). Stop it first: npm run win:repair"
            )
        LOCK_PATH.unlink(missing_ok=True)
    LOCK_PATH.write_text(str(os.getpid()), encoding="ascii")


def release_lock() -> None:
    if not LOCK_PATH.exists():
        return
    try:
        if int(LOCK_PATH.read_text(encoding="utf-8").strip()) == os.getpid():
            LOCK_PATH.unlink(missing_ok=True)
    except ValueError:
        LOCK_PATH.unlink(missing_ok=True)