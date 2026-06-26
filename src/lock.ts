import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const lockPath = path.join(config.projectDir, "data", "bot.lock");

function isProcessAlive(pid: number): boolean {
  if (!pid || pid <= 0) return false;

  if (process.platform === "win32") {
    try {
      const out = execSync(`tasklist /FI "PID eq ${pid}" /NH`, {
        encoding: "utf8",
        windowsHide: true,
      });
      return out.includes(String(pid));
    } catch {
      return false;
    }
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function acquireLock(): void {
  const dataDir = path.dirname(lockPath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (fs.existsSync(lockPath)) {
    const raw = fs.readFileSync(lockPath, "utf8").trim();
    const pid = Number(raw);
    if (pid && isProcessAlive(pid)) {
      throw new Error(
        `Бот уже запущен (PID ${pid}). Сначала: npm run win:stop`
      );
    }
    fs.unlinkSync(lockPath);
  }

  fs.writeFileSync(lockPath, String(process.pid));
}

export function releaseLock(): void {
  if (!fs.existsSync(lockPath)) return;
  const raw = fs.readFileSync(lockPath, "utf8").trim();
  if (Number(raw) === process.pid) {
    fs.unlinkSync(lockPath);
  }
}