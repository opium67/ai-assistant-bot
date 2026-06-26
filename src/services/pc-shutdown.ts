import { spawn } from "node:child_process";
import path from "node:path";
import { config } from "../config.js";

export function schedulePcShutdown(seconds?: number): boolean {
  if (process.platform !== "win32") {
    console.warn("PC shutdown: only Windows supported");
    return false;
  }

  if (!config.shutdownPcEnabled) {
    console.log("PC shutdown: disabled (SHUTDOWN_PC=0)");
    return false;
  }

  const delay = seconds ?? config.shutdownPcDelaySec;
  const script = path.join(config.projectDir, "scripts", "shutdown-pc.ps1");

  try {
    const child = spawn(
      "powershell.exe",
      ["-ExecutionPolicy", "Bypass", "-File", script, "-Seconds", String(delay)],
      { detached: true, stdio: "ignore", windowsHide: true }
    );
    child.unref();
    console.log(`PC shutdown scheduled in ${delay}s`);
    return true;
  } catch (error) {
    console.error("PC shutdown failed:", error);
    return false;
  }
}

export function cancelPcShutdown(): boolean {
  if (process.platform !== "win32") return false;

  const script = path.join(config.projectDir, "scripts", "cancel-shutdown-pc.ps1");
  try {
    spawn(
      "powershell.exe",
      ["-ExecutionPolicy", "Bypass", "-File", script],
      { detached: true, stdio: "ignore", windowsHide: true }
    ).unref();
    return true;
  } catch {
    return false;
  }
}