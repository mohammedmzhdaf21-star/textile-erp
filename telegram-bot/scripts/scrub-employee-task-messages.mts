#!/usr/bin/env npx tsx
/**
 * Scrub Point-bot task DMs for non-tester employees.
 *
 * SAFETY: forwardMessage / copyMessage probing into the owner chat is DISABLED.
 * It briefly showed employee names/photos in the owner's chat. Do not re-enable.
 *
 * Safe deletion requires recorded outbound message ids (data/outbound-messages.json),
 * which only exist for messages sent after outbound tracking shipped.
 *
 * Usage:
 *   npx tsx scripts/scrub-employee-task-messages.mts            # dry-run (store ids only)
 *   npx tsx scripts/scrub-employee-task-messages.mts --execute
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from '../src/api.js';
import { loadEnvKey } from '../src/env.js';
import { canUseTasks, ensureTasksFeature, ensureTasksTestersDefaults } from '../src/features.js';
import { listOutboundMessages } from '../src/outboundMessages.js';
import { listPointMembers } from '../src/pointMembers.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(botRoot, 'data');
const execute = process.argv.includes('--execute');

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function main() {
  ensureTasksFeature();
  ensureTasksTestersDefaults();

  if (process.argv.includes('--probe') || process.argv.includes('--lookback')) {
    console.error(
      'REFUSED: forward/copy probing into owner chat is permanently disabled (owner-visible glitch).'
    );
    console.error('Only outbound-messages.json task ids can be deleted safely.');
    process.exit(2);
  }

  const token = loadEnvKey('TELEGRAM_BOT_TOKEN') || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN missing');
  const api = new TelegramApi(token);

  const employees = listPointMembers('approved').filter((m) => !canUseTasks(m.userId));
  const outboundPath = path.join(dataDir, 'outbound-messages.json');
  if (fs.existsSync(outboundPath)) {
    const dest = path.join(dataDir, `backup-${stamp()}-outbound-messages.json`);
    fs.copyFileSync(outboundPath, dest);
    console.log('backup_outbound:', dest);
  }

  console.log(
    JSON.stringify(
      {
        mode: execute ? 'execute' : 'dry-run',
        probe: 'disabled',
        note: 'No forward/copy into owner chat. Only recorded task outbound ids.',
        employees: employees.map((e) => ({ userId: e.userId, name: e.name })),
      },
      null,
      2
    )
  );

  const summary: Record<
    string,
    { deleted: number[]; wouldDelete: number[]; failed: string[]; noRecordedIds: boolean }
  > = {};

  for (const emp of employees) {
    const taskIds = listOutboundMessages({ userId: emp.userId, kind: 'task' }).map(
      (r) => r.messageId
    );
    summary[String(emp.userId)] = {
      deleted: [],
      wouldDelete: [],
      failed: [],
      noRecordedIds: taskIds.length === 0,
    };
    if (taskIds.length === 0) {
      console.log(
        `${emp.name} (${emp.userId}): no recorded task message ids — older DMs left in place (cannot delete safely without probing)`
      );
      continue;
    }
    for (const messageId of taskIds) {
      if (!execute) {
        summary[String(emp.userId)]!.wouldDelete.push(messageId);
        continue;
      }
      try {
        await api.deleteMessage(emp.userId, messageId);
        summary[String(emp.userId)]!.deleted.push(messageId);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        summary[String(emp.userId)]!.failed.push(`${messageId}:${msg.slice(0, 100)}`);
      }
    }
    const s = summary[String(emp.userId)]!;
    console.log(
      `${emp.name} (${emp.userId}): deleted=${s.deleted.length} would_delete=${s.wouldDelete.length} failed=${s.failed.length}`
    );
  }

  const outPath = path.join(
    dataDir,
    `scrub-task-messages-${execute ? 'execute' : 'dry'}-storeonly-${stamp()}.json`
  );
  fs.writeFileSync(
    outPath,
    `${JSON.stringify(
      {
        mode: execute ? 'execute' : 'dry-run',
        probe: 'disabled',
        undeletedReason:
          'Pre-tracking task DMs cannot be identified without owner-visible forward/copy probing (disabled).',
        summary,
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  console.log('report:', outPath);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
