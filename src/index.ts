import { Bot } from "grammy";
import cron from "node-cron";
import { config } from "./config.js";
import "./db/database.js";
import { runBootstrap } from "./services/bootstrap.js";
import { registerCommands } from "./handlers/commands.js";
import { registerLearningCommands } from "./handlers/learning.js";
import { registerPeopleCommands } from "./handlers/people.js";
import { registerMenu } from "./handlers/menu.js";
import { registerMessages } from "./handlers/messages.js";
import { setBotInfo } from "./bot-info.js";
import { startHeartbeat } from "./heartbeat.js";
import { acquireLock, releaseLock } from "./lock.js";
import { logCrash } from "./crash-log.js";
import * as reminders from "./services/reminders.js";
import { sendDueReminder } from "./services/reminder-delivery.js";
import { refreshStaleWebKnowledge } from "./services/knowledge-refresh.js";
import { purgeStaleSearchCache } from "./services/search-cache.js";
import { registerShutdownCallback } from "./services/shutdown.js";
import { runMorningBriefings } from "./services/morning-briefing.js";
import { processDueRecurringReminders } from "./services/recurring-delivery.js";
import { registerMediaHandlers } from "./handlers/media.js";
import { checkWatchlistPrices } from "./services/watchlist.js";
import { runDeadlineNotifications } from "./services/deadline-notifications.js";
import { registerTaskInlineHandlers } from "./handlers/task-inline.js";
import { registerVoiceConfirmHandlers } from "./handlers/voice-confirm.js";
import { registerBroadcastHandlers } from "./handlers/broadcast.js";
import { isGroqSttAvailable } from "./services/groq-stt.js";
import { formatModelPoolStatus } from "./services/model-pool.js";

acquireLock();
runBootstrap();
startHeartbeat();

process.on("exit", releaseLock);
process.on("SIGINT", () => {
  releaseLock();
  process.exit(0);
});

function is409Conflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "error_code" in error &&
    (error as { error_code: number }).error_code === 409
  );
}

const bot = new Bot(config.telegramToken);

await bot.init();
setBotInfo(bot.botInfo.username ?? "", bot.botInfo.id);
console.log(`Bot username: @${bot.botInfo.username}`);
console.log(`Group triggers: ${config.groupTriggerWords.join(", ")}`);

registerCommands(bot);
registerPeopleCommands(bot);
registerLearningCommands(bot);
registerMenu(bot);
registerMessages(bot);
registerMediaHandlers(bot);
registerTaskInlineHandlers(bot);
registerVoiceConfirmHandlers(bot);
registerBroadcastHandlers(bot);

registerShutdownCallback(async () => {
  pollingGeneration++;
  try {
    await bot.stop();
  } catch {
    /* ignore */
  }
  releaseLock();
  console.log("Bot shutdown by user request (sleep mode)");
  process.exit(0);
});

bot.catch((err) => {
  logCrash("Bot handler error", err.error ?? err);
});

async function processDueReminders(): Promise<void> {
  const due = reminders.getDueReminders(new Date());
  for (const reminder of due) {
    const sent = await sendDueReminder(bot.api, reminder, config.timezone);
    if (sent) {
      reminders.markReminderSent(reminder.id);
    }
  }
  await processDueRecurringReminders(bot.api);
}

setInterval(() => {
  void processDueReminders();
}, 5_000);

cron.schedule("* * * * *", () => {
  void processDueReminders();
});

cron.schedule(
  "0 6 * * *",
  () => {
    console.log("Daily knowledge refresh started");
    purgeStaleSearchCache();
    void refreshStaleWebKnowledge();
  },
  { timezone: config.timezone }
);

const morningCron = `${config.morningBriefingCronMinute} ${config.morningBriefingCronHour} * * 1-5`;
cron.schedule(
  morningCron,
  () => {
    console.log("Morning briefing cron backup (weekdays 9:10)");
    void runMorningBriefings(bot.api, { cronBackup: true });
  },
  { timezone: config.timezone }
);

setTimeout(() => {
  console.log("Morning briefing on PC boot");
  void runMorningBriefings(bot.api, { onBoot: true });
}, 12_000);

setTimeout(() => {
  const stale = purgeStaleSearchCache();
  if (stale > 0) console.log(`Purged ${stale} stale search cache entries`);
}, 30_000);

cron.schedule(
  "0 10 * * *",
  () => {
    console.log("IKEA watchlist price check");
    void checkWatchlistPrices(async (userId, text) => {
      await bot.api.sendMessage(userId, text, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
    });
  },
  { timezone: config.timezone }
);

cron.schedule(
  "15 9 * * 1-5",
  () => {
    console.log("Task deadline notifications");
    void runDeadlineNotifications(bot.api);
  },
  { timezone: config.timezone }
);

console.log("🤖 AI Assistant Bot starting...");
console.log(`Model: ${config.grokModel}`);
console.log(`Timezone: ${config.timezone}`);
console.log(`Groq STT: ${isGroqSttAvailable() ? "on (voice only)" : "off"}`);
console.log(`Grok backend: ${config.grokBackend}`);
console.log(formatModelPoolStatus());
console.log(`Watchdog external: every ${config.watchdogIntervalMin} min (silent VBS)`);

let pollingGeneration = 0;
let restartTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePollingRestart(reason: string, delayMs = 12_000): void {
  if (restartTimer) return;
  logCrash(`Polling restart scheduled: ${reason}`);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    void runPollingLoop();
  }, delayMs);
}

async function runPollingLoop(): Promise<void> {
  const generation = ++pollingGeneration;

  try {
    await bot.api.deleteWebhook({ drop_pending_updates: true });
    console.log("Webhook cleared, polling mode");

    await bot.start({
      onStart: () => {
        console.log("✅ Bot is running. Press Ctrl+C to stop.");
      },
    });

    if (generation === pollingGeneration) {
      logCrash("Polling loop ended unexpectedly");
      schedulePollingRestart("loop ended");
    }
  } catch (error) {
    if (generation !== pollingGeneration) return;

    if (is409Conflict(error)) {
      logCrash("409 Conflict on start()", error);
      try {
        await bot.stop();
      } catch {
        /* ignore */
      }
      schedulePollingRestart("409 on start", 15_000);
      return;
    }

    logCrash("Fatal polling error", error);
    schedulePollingRestart("fatal error", 20_000);
  }
}

process.on("uncaughtException", (error) => {
  logCrash("uncaughtException", error);
  schedulePollingRestart("uncaughtException", 15_000);
});

process.on("unhandledRejection", (reason) => {
  if (is409Conflict(reason)) {
    logCrash("409 Conflict — другой экземпляр бота", reason);
    pollingGeneration++;
    void bot.stop().catch(() => undefined);
    schedulePollingRestart("409 unhandledRejection", 15_000);
    return;
  }
  logCrash("unhandledRejection", reason);
});

await runPollingLoop();