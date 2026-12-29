import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi, TelegramApiError } from './api.js';
import { resolveAttendanceChatId } from './attendance.js';
import { startAttendanceScheduler } from './attendanceScheduler.js';
import { StandaloneTelegramBot } from './bot.js';
import { resolveCameraPublicUrl, startCameraServer } from './cameraServer.js';
import { ControlTelegramBot } from './controlBot.js';
import { loadEnvKey } from './env.js';
import { startPointsScheduler } from './pointsScheduler.js';
import { startTaskCountdownScheduler } from './taskCountdownScheduler.js';
import {
  countStats,
  findWork,
  getErakekanPath,
  isAttendanceWorkTitle,
  resetAttendanceWorksToOpen,
} from './erakekan.js';
import { buildStartGroupUrl } from './link.js';
import {
  ensureAttendanceChatPhotoFeature,
  ensureTasksFeature,
  ensureTasksTestersDefaults,
  isAttendanceChatPhotoEnabled,
  isTasksEnabled,
  listTasksTesters,
} from './features.js';
import { ensurePointMembersGrandfathered } from './pointMembers.js';
import { clearAttendancePointSessions } from './sessions.js';
import { getAttendanceGroupStorePath, getStorePath, readLinkedGroup } from './store.js';
import type { TelegramUpdate, TelegramUser } from './types.js';

const botRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pollHeartbeatPath = path.join(botRootDir, 'data', 'poll-heartbeat.json');

/** Touch a small heartbeat file so a cron watchdog can detect frozen pollers after VM suspend. */
function writePollHeartbeat(label: string, extra: Record<string, unknown> = {}) {
  try {
    const dir = path.dirname(pollHeartbeatPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    let current: Record<string, unknown> = {};
    try {
      if (fs.existsSync(pollHeartbeatPath)) {
        current = JSON.parse(fs.readFileSync(pollHeartbeatPath, 'utf8')) as Record<string, unknown>;
      }
    } catch {
      current = {};
    }
    const nowIso = new Date().toISOString();
    current.updatedAt = nowIso;
    current[label] = { at: nowIso, ...extra };
    const tmp = `${pollHeartbeatPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(current)}\n`, 'utf8');
    fs.renameSync(tmp, pollHeartbeatPath);
  } catch (error) {
    console.error('[heartbeat] write failed', error);
  }
}

/** Drop stamps left by the previous process so the watchdog judges only this one. */
function resetPollHeartbeat() {
  try {
    fs.mkdirSync(path.dirname(pollHeartbeatPath), { recursive: true });
    const tmp = `${pollHeartbeatPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ updatedAt: new Date().toISOString() })}\n`, 'utf8');
    fs.renameSync(tmp, pollHeartbeatPath);
  } catch (error) {
    console.error('[heartbeat] reset failed', error);
  }
}

/** Keep retrying startup getMe through Telegram outages instead of crash-looping. */
async function getMeWithRetry(label: string, api: TelegramApi): Promise<TelegramUser> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await api.getMe();
    } catch (error) {
      const code = error instanceof TelegramApiError ? error.errorCode : null;
      if (code === 401 || code === 404) throw error;
      const waitMs = Math.min(30_000, 2_000 * attempt);
      console.error(`[${label}] getMe failed (attempt ${attempt}), retrying in ${waitMs / 1000}s:`, error);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

async function pollBot(
  label: string,
  api: TelegramApi,
  handleUpdate: (update: TelegramUpdate) => Promise<void>
) {
  let offset: number | undefined;
  let lastHeartbeat = 0;
  // Keep getUpdates moving while handlers (sendMessage) may be slow/retrying.
  // Serial queue preserves per-bot session order without blocking Telegram acks.
  const pending: TelegramUpdate[] = [];
  let draining: Promise<void> = Promise.resolve();

  const enqueue = (update: TelegramUpdate) => {
    pending.push(update);
    draining = draining.then(async () => {
      while (pending.length > 0) {
        const next = pending.shift();
        if (!next) break;
        try {
          await handleUpdate(next);
        } catch (error) {
          console.error(`[${label}] Failed to handle update`, next.update_id, error);
        }
      }
    });
  };

  // Seed this poller so a poller that never succeeds is still visible to the watchdog.
  writePollHeartbeat(label, { updates: 0, offset: null, pid: process.pid, starting: true });

  for (;;) {
    try {
      const updates = await api.getUpdates(offset);
      const now = Date.now();
      writePollHeartbeat(label, {
        updates: updates.length,
        offset: offset ?? null,
        pid: process.pid,
      });
      if (now - lastHeartbeat > 60_000) {
        console.log(`[${label}] poll ok (updates=${updates.length}, offset=${offset ?? 'none'})`);
        lastHeartbeat = now;
      }
      for (const update of updates) {
        offset = update.update_id + 1;
        const preview =
          update.message?.text ||
          update.callback_query?.data ||
          update.my_chat_member?.new_chat_member.status ||
          '';
        if (preview) {
          console.log(`[${label}] update ${update.update_id}: ${String(preview).slice(0, 80)}`);
        }
        enqueue(update);
      }
    } catch (error) {
      const detail = String((error as Error)?.message || error || '');
      const conflict = /Conflict: terminated by other getUpdates/i.test(detail);
      const aborted =
        /AbortError|aborted|This operation was aborted/i.test(detail) ||
        (error as { name?: string })?.name === 'AbortError';
      // Abort on long-poll is usually a soft timeout/network blip — retry quickly.
      const waitMs = conflict ? 15000 : aborted ? 500 : 3000;
      if (conflict) {
        console.error(
          `[${label}] Polling error, retrying in ${waitMs / 1000}s: 409 getUpdates conflict (another instance?)`
        );
        try {
          await api.deleteWebhook();
        } catch {
          // ignore — polling-only bots may have no webhook
        }
      } else if (aborted) {
        console.error(`[${label}] Long-poll aborted, retrying in ${waitMs}ms`);
      } else {
        console.error(`[${label}] Polling error, retrying in ${waitMs / 1000}s:`, error);
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

async function main() {
  const mainToken = loadEnvKey('TELEGRAM_BOT_TOKEN');
  if (!mainToken) {
    console.error('Missing TELEGRAM_BOT_TOKEN.');
    console.error('1. Open Telegram and message @BotFather');
    console.error('2. Send /newbot and follow the prompts');
    console.error('3. Copy the token into telegram-bot/.env (see .env.example)');
    process.exit(1);
  }

  resetPollHeartbeat();
  const mainApi = new TelegramApi(mainToken);
  // Ensure polling mode (a leftover webhook or sibling getUpdates causes silent 409s).
  try {
    await mainApi.deleteWebhook(false);
  } catch (error) {
    console.error('[main] deleteWebhook failed (continuing):', error);
  }
  const mainMe = await getMeWithRetry('main', mainApi);
  if (!mainMe.is_bot || !mainMe.username) {
    throw new Error('Main bot token is valid but did not return a bot username');
  }

  const cameraPort = Number(loadEnvKey('CAMERA_PORT') || process.env.CAMERA_PORT || '3099');
  const cameraPublicUrl = resolveCameraPublicUrl(loadEnvKey);
  startCameraServer({
    port: cameraPort,
    botToken: mainToken,
    api: mainApi,
    publicBaseUrl: cameraPublicUrl || `http://127.0.0.1:${cameraPort}`,
  });

  const mainBot = new StandaloneTelegramBot(
    mainApi,
    {
      id: mainMe.id,
      username: mainMe.username,
      firstName: mainMe.first_name,
    },
    cameraPublicUrl,
    mainToken
  );

  const startGroupUrl = buildStartGroupUrl(mainMe.username);
  const linked = readLinkedGroup();
  const stats = countStats();

  console.log('Standalone Telegram bots are running (not linked to Textile ERP).');
  console.log(`Main bot: @${mainMe.username} (${mainMe.first_name})`);
  console.log(`Create / link a group: ${startGroupUrl}`);
  console.log(`Linked-group store: ${getStorePath()}`);
  console.log(
    `ئەرکەکان store: ${getErakekanPath()} (${stats.branches} branches, ${stats.works} works)`
  );
  if (cameraPublicUrl) {
    console.log(`Before-photo camera webapp: ${cameraPublicUrl}`);
  } else {
    console.log(
      'Before-photo camera webapp: set CAMERA_WEBAPP_URL or ERP_PUBLIC_URL (e.g. https://erp.example.com/telegram-camera)'
    );
  }
  if (linked) {
    console.log(`Already linked: ${linked.title} (${linked.chatId})`);
  } else {
    console.log('No group linked yet. Open the URL above in Telegram to create or pick a group.');
  }

  const attendanceDest = resolveAttendanceChatId();
  console.log(`Attendance group store: ${getAttendanceGroupStorePath()}`);
  if (attendanceDest.chatId) {
    console.log(
      `Attendance selfie chat: ${attendanceDest.title || attendanceDest.chatId} (${attendanceDest.chatId}) via ${attendanceDest.source}`
    );
  } else {
    console.log(
      'Attendance selfie chat: not linked — queue until /attendance_link in the attendance group (or ATTENDANCE_CHAT_ID).'
    );
  }
  const resetAtt = resetAttendanceWorksToOpen();
  if (resetAtt > 0) {
    console.log(`[attendance] reset ${resetAtt} title(s) out of take/before/after back to open (selfie-only)`);
  }
  const clearedSessions = clearAttendancePointSessions((branchId, workId) => {
    const found = findWork(branchId, workId);
    return Boolean(found && isAttendanceWorkTitle(found.work.title));
  });
  if (clearedSessions > 0) {
    console.log(
      `[attendance] cleared ${clearedSessions} stuck before/after point session(s) on attendance titles`
    );
  }

  ensureTasksFeature();
  ensureTasksTestersDefaults();
  ensureAttendanceChatPhotoFeature();
  console.log(
    `[features] tasks_enabled=${isTasksEnabled() ? 'ON' : 'OFF'} testers=${listTasksTesters().join(',') || '(none)'} attendance_chat_photo=${isAttendanceChatPhotoEnabled() ? 'ON' : 'OFF'}`
  );

  const grandfather = ensurePointMembersGrandfathered();
  console.log(
    `[point-members] grandfathered approved=${grandfather.totalApproved} newlyAdded=${grandfather.added}`
  );

  startAttendanceScheduler({
    api: mainApi,
    botToken: mainToken,
    resolvePublicCameraUrl: () => resolveCameraPublicUrl(loadEnvKey),
  });
  startPointsScheduler();
  startTaskCountdownScheduler(mainApi);

  const pollers: Array<Promise<void>> = [
    pollBot('main', mainApi, (update) => mainBot.handleUpdate(update)),
  ];

  const controlToken = loadEnvKey('TELEGRAM_CONTROL_BOT_TOKEN');
  if (controlToken) {
    writePollHeartbeat('control', { updates: 0, offset: null, pid: process.pid, starting: true });
    const controlApi = new TelegramApi(controlToken);
    try {
      await controlApi.deleteWebhook(false);
    } catch (error) {
      console.error('[control] deleteWebhook failed (continuing):', error);
    }
    const controlMe = await getMeWithRetry('control', controlApi);
    if (!controlMe.is_bot || !controlMe.username) {
      throw new Error('Control bot token is valid but did not return a bot username');
    }

    mainBot.setControlApi(controlApi);

    const controlBot = new ControlTelegramBot(
      controlApi,
      {
        id: controlMe.id,
        username: controlMe.username,
        firstName: controlMe.first_name,
      },
      mainMe.username,
      mainApi
    );

    console.log(`Control bot: @${controlMe.username}`);
    console.log(
      `Open @${controlMe.username}: add works, then ناردن بۆ پۆینت to assign multiple to the point bot.`
    );
    pollers.push(pollBot('control', controlApi, (update) => controlBot.handleUpdate(update)));
  } else {
    console.log('Control bot: not configured yet (set TELEGRAM_CONTROL_BOT_TOKEN in .env).');
  }

  await Promise.all(pollers);
}

// A stray rejected promise from one handler or scheduler must not stop both pollers.
process.on('unhandledRejection', (error) => {
  console.error('[process] unhandled rejection', error);
});

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
