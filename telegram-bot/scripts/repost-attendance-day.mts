#!/usr/bin/env npx tsx
/**
 * Re-post attendance group selfies for a localDate after accidental group deletes.
 *
 * Uses attendance.json completions + on-disk photos. Caption matches
 * formatAttendanceCaption (includes original localDate/localTime).
 *
 * Usage:
 *   npx tsx scripts/repost-attendance-day.mts --date=2026-12-09
 *   npx tsx scripts/repost-attendance-day.mts --date=2026-12-09 --execute
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from '../src/api.js';
import {
  formatAttendanceCaption,
  markAttendanceGroupPosted,
  type AttendanceCompletion,
} from '../src/attendance.js';
import { withGroupChatMigration } from '../src/chatMigration.js';
import { loadEnvKey } from '../src/env.js';
import { recordOutboundFromSendResult } from '../src/outboundMessages.js';
import { readAttendanceGroup } from '../src/store.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(botRoot, 'data');
const execute = process.argv.includes('--execute');
/** Skip existence probe and always re-send (use when group messages were wiped). */
const force = process.argv.includes('--force');
const dateArg = process.argv.find((a) => a.startsWith('--date='));
const localDate = dateArg?.split('=')[1]?.trim() || '';

if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
  console.error('Usage: npx tsx scripts/repost-attendance-day.mts --date=YYYY-MM-DD [--execute]');
  process.exit(2);
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function messageStillExists(
  api: TelegramApi,
  chatId: string,
  messageId: number,
  caption: string
): Promise<boolean> {
  try {
    // Re-apply the correct caption — succeeds only if the message still exists.
    await api.editMessageCaption(chatId, messageId, caption);
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error || '');
    if (/message is not modified/i.test(msg)) return true;
    if (
      /message to edit not found|MESSAGE_ID_INVALID|message can't be edited/i.test(msg)
    ) {
      return false;
    }
    // Transient network failures must NOT be treated as "exists" — that skips real restores.
    if (/fetch failed|ETIMEDOUT|AbortError|network|socket|ConnectTimeout/i.test(msg)) {
      console.warn(`[repost] existence probe network fail for ${messageId} — treating as missing`);
      return false;
    }
    // Other unexpected errors: avoid duplicate posts.
    console.warn(`[repost] existence probe ambiguous for ${messageId}: ${msg}`);
    return true;
  }
}

async function main() {
  const token = loadEnvKey('TELEGRAM_BOT_TOKEN') || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN missing');
  const api = new TelegramApi(token);
  const group = readAttendanceGroup();
  const chatId = group?.chatId;
  if (!chatId) throw new Error('attendance group not linked');

  const storePath = path.join(dataDir, 'attendance.json');
  const backupPath = path.join(dataDir, `backup-${stamp()}-attendance.json`);
  fs.copyFileSync(storePath, backupPath);
  console.log('backup:', backupPath);

  const raw = JSON.parse(fs.readFileSync(storePath, 'utf8')) as {
    completions?: Record<string, Record<string, AttendanceCompletion>>;
  };
  const day = raw.completions?.[localDate] || {};
  const rows = Object.values(day).sort((a, b) =>
    String(a.localTime || '').localeCompare(String(b.localTime || ''))
  );

  console.log(
    JSON.stringify(
      {
        mode: execute ? 'execute' : 'dry-run',
        force,
        localDate,
        chatId,
        title: group?.title,
        count: rows.length,
      },
      null,
      2
    )
  );

  const report: Array<Record<string, unknown>> = [];

  for (const completion of rows) {
    // Double-check caption time is the stored check-in time (not "now").
    const caption = formatAttendanceCaption(completion);
    if (!caption.includes(`🕒 ${completion.localTime}`) && !caption.includes(completion.localTime)) {
      throw new Error(
        `Caption missing stored localTime ${completion.localTime} for user ${completion.userId}`
      );
    }
    const photoOk = Boolean(completion.photoPath && fs.existsSync(completion.photoPath));
    const mid = completion.groupMessageId ?? null;
    let exists = false;
    if (!force && mid != null) {
      exists = await messageStillExists(api, chatId, mid, caption);
    }

    const entry = {
      userId: completion.userId,
      name: completion.name,
      localTime: completion.localTime,
      branch: completion.workBranchName || completion.workBranchId || null,
      late: completion.late,
      oldMessageId: mid,
      photoOk,
      caption,
      action: exists ? 'skip_exists' : execute ? 'will_send' : 'would_send',
    };

    if (exists) {
      report.push({ ...entry, action: 'skip_exists' });
      console.log(
        `SKIP exists mid=${mid} ${completion.name} ${completion.localTime} branch=${entry.branch}`
      );
      continue;
    }

    if (!execute) {
      report.push(entry);
      console.log(
        `WOULD_SEND ${completion.name} ${completion.localTime} branch=${entry.branch} photo=${photoOk}`
      );
      console.log(caption);
      console.log('---');
      continue;
    }

    const sent = await withGroupChatMigration(chatId, async (effectiveChatId) => {
      if (photoOk) {
        const buffer = fs.readFileSync(completion.photoPath!);
        return (await api.sendPhoto(effectiveChatId, buffer, {
          caption,
          filename: 'attendance.jpg',
          track: { kind: 'attendance' },
        })) as { message_id?: number };
      }
      return await api.sendMessage(effectiveChatId, caption, { track: { kind: 'attendance' } });
    });

    const newId = Number(sent?.message_id);
    if (!Number.isFinite(newId) || newId <= 0) {
      report.push({ ...entry, action: 'send_failed', error: 'no message_id' });
      console.error(`FAILED ${completion.name}: no message_id`);
      continue;
    }

    markAttendanceGroupPosted(completion.userId, localDate, { messageId: newId });
    recordOutboundFromSendResult(completion.userId, sent, 'attendance', caption);
    report.push({
      ...entry,
      action: photoOk ? 'sent_photo' : 'sent_text',
      newMessageId: newId,
    });
    console.log(
      `SENT mid=${newId} ${completion.name} ${completion.localTime} branch=${entry.branch} photo=${photoOk}`
    );
  }

  const out = path.join(
    dataDir,
    `repost-attendance-${localDate}-${execute ? 'execute' : 'dry'}-${stamp()}.json`
  );
  fs.writeFileSync(out, `${JSON.stringify({ localDate, chatId, report }, null, 2)}\n`);
  console.log('report:', out);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
