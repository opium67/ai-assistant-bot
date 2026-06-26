import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const heartbeatPath = path.join(config.projectDir, "data", "heartbeat.json");

export function startHeartbeat(): void {
  const dataDir = path.dirname(heartbeatPath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const write = () => {
    fs.writeFileSync(
      heartbeatPath,
      JSON.stringify({ pid: process.pid, at: new Date().toISOString() }, null, 0)
    );
  };

  write();
  setInterval(write, 10_000);
}