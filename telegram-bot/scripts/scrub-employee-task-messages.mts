#!/usr/bin/env npx tsx
/**
 * Scrub old Point-bot task DMs from non-tester employee private chats.
 *
 * Strategy:
 * 1) Use recorded outbound task message ids (data/outbound-messages.json) when present.
 * 2) Probe recent message ids via forwardMessage → owner private chat (disable_notification),
 *    classify text from the API response, immediately delete the owner copy.
 *    Never forwards to anyone except the control owner.
 *
 * Usage:
 *   npx tsx scripts/scrub-employee-task-messages.mts            # dry-run
 *   npx tsx scripts/scrub-employee-task-messages.mts --execute
 *   npx tsx scripts/scrub-employee-task-messages.mts --lookback 200 --execute
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from '../src/api.js';
import { loadEnvKey } from '../src/env.js';
import { canUseTasks, ensureTasksFeature, ensureTasksTestersDefaults } from '../src/features.js';
import { listOutboundMessages } from '../src/outboundMessages.js';
import { readControlOwner } from '../src/owner.js';
import { listPointMembers } from '../src/pointMembers.js';
import { classifyPointPrivateMessage } from '../src/taskMessageClassify.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(botRoot, 'data');
const execute = process.argv.includes('--execute');
const lookbackArg = process.argv.find((a) => a.startsWith('--lookback='));
const LOOKBACK = Math.max(
  20,
  Math.min(500, lookbackArg ? Number(lookbackArg.split('=')[1]) : 180)
);
const DELAY_MS = 75;

type ProbeRow = {
  userId: number;
  name: string;
  messageId: number;
  source: 'outbound_store' | 'probe';
  verdict: string;
  reason: string;
  preview: string;
  action: 'would_delete' | 'deleted' | 'kept' | 'failed_delete' | 'too_old_or_gone' | 'skipped';
  error?: string;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function resolveOwnerId(): number {
  const envId = Number(
    loadEnvKey('TELEGRAM_CONTROL_OWNER_ID') || process.env.TELEGRAM_CONTROL_OWNER_ID || ''
  );
  if (Number.isFinite(envId) && envId > 0) return Math.trunc(envId);
  const owner = readControlOwner();
  const id = Number(owner?.telegramUserId);
  if (Number.isFinite(id) && id > 0) return Math.trunc(id);
  return 8122970338;
}

function previewOf(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120);
}

async function main() {
  ensureTasksFeature();
  ensureTasksTestersDefaults();

  const token = loadEnvKey('TELEGRAM_BOT_TOKEN') || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN missing');
  const api = new TelegramApi(token);
  const me = await api.getMe();
  const botId = me.id;
  const ownerId = resolveOwnerId();

  const employees = listPointMembers('approved').filter((m) => !canUseTasks(m.userId));
  console.log(
    JSON.stringify(
      {
        mode: execute ? 'execute' : 'dry-run',
        bot: me.username,
        ownerId,
        lookback: LOOKBACK,
        employees: employees.map((e) => ({ userId: e.userId, name: e.name })),
      },
      null,
      2
    )
  );

  // Backup outbound store if present.
  const outboundPath = path.join(dataDir, 'outbound-messages.json');
  if (fs.existsSync(outboundPath)) {
    const dest = path.join(dataDir, `backup-${stamp()}-outbound-messages.json`);
    fs.copyFileSync(outboundPath, dest);
    console.log('backup_outbound:', dest);
  }

  const report: ProbeRow[] = [];
  const summary: Record<
    string,
    { deleted: number[]; wouldDelete: number[]; kept: number; failed: string[]; tooOld: number[] }
  > = {};

  for (const emp of employees) {
    summary[emp.userId] = { deleted: [], wouldDelete: [], kept: 0, failed: [], tooOld: [] };
    const knownTaskIds = new Set(
      listOutboundMessages({ userId: emp.userId, kind: 'task' }).map((r) => r.messageId)
    );
    const protectIds = new Set(
      listOutboundMessages({
        userId: emp.userId,
        kind: ['attendance', 'access'],
      }).map((r) => r.messageId)
    );

    // Anchor to discover high water mark for this private chat.
    let high = 0;
    try {
      const anchor = await api.sendMessage(
        emp.userId,
        'پشکنینی پاککردنەوەی ئەرک (کاتی) — دەسڕدرێتەوە.',
        { track: { kind: 'system' } }
      );
      high = anchor.message_id;
      // Always remove anchor (even dry-run) so we don't leave clutter.
      try {
        await api.deleteMessage(emp.userId, high);
      } catch {
        // keep if delete fails
      }
    } catch (error) {
      console.error('anchor failed', emp.userId, emp.name, error);
      continue;
    }

    const candidates = new Set<number>();
    for (const id of knownTaskIds) {
      if (id > 0 && id < high) candidates.add(id);
    }
    for (let id = high - 1; id >= Math.max(1, high - LOOKBACK); id -= 1) {
      candidates.add(id);
    }

    const sorted = [...candidates].sort((a, b) => b - a);
    for (const messageId of sorted) {
      await sleep(DELAY_MS);
      if (protectIds.has(messageId) && !knownTaskIds.has(messageId)) {
        summary[emp.userId]!.kept += 1;
        report.push({
          userId: emp.userId,
          name: emp.name,
          messageId,
          source: 'outbound_store',
          verdict: 'keep',
          reason: 'recorded_attendance_or_access',
          preview: '',
          action: 'kept',
        });
        continue;
      }

      let forwarded: Awaited<ReturnType<TelegramApi['forwardMessage']>> | null = null;
      try {
        forwarded = await api.forwardMessage(ownerId, emp.userId, messageId, {
          disable_notification: true,
        });
      } catch {
        // Gap / already deleted / not forwardable — ignore quietly.
        continue;
      }

      const copyId = forwarded.message_id;
      const text = forwarded.text || forwarded.caption || '';
      // forwardMessage result `from` is the bot that forwarded — use forward_from / origin.
      const originUser =
        forwarded.forward_from ||
        forwarded.forward_origin?.sender_user ||
        null;
      const fromBot = knownTaskIds.has(messageId)
        ? true
        : originUser
          ? Boolean(originUser.is_bot) || originUser.id === botId
          : null;
      const classified = classifyPointPrivateMessage({
        text: forwarded.text,
        caption: forwarded.caption,
        hasPhoto: Boolean(forwarded.photo?.length),
        fromBot,
      });

      // Always delete the owner-side probe copy immediately.
      try {
        await api.deleteMessage(ownerId, copyId);
      } catch {
        // ignore
      }

      // Prefer store-marked task ids when classifier is unsure.
      let verdict = classified.verdict;
      let reason = classified.reason;
      if (knownTaskIds.has(messageId) && verdict === 'keep' && reason === 'default_keep') {
        verdict = 'delete_task';
        reason = 'recorded_task_outbound';
      }

      if (verdict !== 'delete_task') {
        summary[emp.userId]!.kept += 1;
        report.push({
          userId: emp.userId,
          name: emp.name,
          messageId,
          source: knownTaskIds.has(messageId) ? 'outbound_store' : 'probe',
          verdict,
          reason,
          preview: previewOf(text),
          action: 'kept',
        });
        continue;
      }

      if (!execute) {
        summary[emp.userId]!.wouldDelete.push(messageId);
        report.push({
          userId: emp.userId,
          name: emp.name,
          messageId,
          source: knownTaskIds.has(messageId) ? 'outbound_store' : 'probe',
          verdict,
          reason,
          preview: previewOf(text),
          action: 'would_delete',
        });
        continue;
      }

      try {
        await api.deleteMessage(emp.userId, messageId);
        summary[emp.userId]!.deleted.push(messageId);
        report.push({
          userId: emp.userId,
          name: emp.name,
          messageId,
          source: knownTaskIds.has(messageId) ? 'outbound_store' : 'probe',
          verdict,
          reason,
          preview: previewOf(text),
          action: 'deleted',
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        const tooOld = /can't be deleted|message to delete not found|MESSAGE_DELETE_FORBIDDEN|message can't be deleted/i.test(
          msg
        );
        if (tooOld) summary[emp.userId]!.tooOld.push(messageId);
        else summary[emp.userId]!.failed.push(`${messageId}:${msg.slice(0, 80)}`);
        report.push({
          userId: emp.userId,
          name: emp.name,
          messageId,
          source: knownTaskIds.has(messageId) ? 'outbound_store' : 'probe',
          verdict,
          reason,
          preview: previewOf(text),
          action: tooOld ? 'too_old_or_gone' : 'failed_delete',
          error: msg.slice(0, 160),
        });
      }
    }
  }

  const outPath = path.join(
    dataDir,
    `scrub-task-messages-${execute ? 'execute' : 'dry'}-${stamp()}.json`
  );
  fs.writeFileSync(
    outPath,
    `${JSON.stringify({ mode: execute ? 'execute' : 'dry-run', lookback: LOOKBACK, summary, report }, null, 2)}\n`,
    'utf8'
  );

  console.log('--- per employee ---');
  for (const emp of employees) {
    const s = summary[emp.userId]!;
    console.log(
      `${emp.name} (${emp.userId}): deleted=${s.deleted.length} would_delete=${s.wouldDelete.length} kept_hits=${s.kept} too_old=${s.tooOld.length} failed=${s.failed.length}`
    );
    if (s.deleted.length) console.log('  deleted ids:', s.deleted.join(','));
    if (s.wouldDelete.length) console.log('  would_delete ids:', s.wouldDelete.join(','));
    if (s.tooOld.length) console.log('  too_old/gone ids:', s.tooOld.join(','));
    if (s.failed.length) console.log('  failed:', s.failed.join(' | '));
  }
  console.log('report:', outPath);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
