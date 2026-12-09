#!/usr/bin/env npx tsx
/**
 * Backup + recall non-attendance Point queue → listed, clear non-tester task sessions,
 * optionally push attendance-only reply keyboards to approved employees.
 *
 * Usage (on Vultr):
 *   cd /opt/textile-erp/telegram-bot
 *   npx tsx scripts/clear-employee-task-state.mts           # data only
 *   npx tsx scripts/clear-employee-task-state.mts --push-menus
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from '../src/api.js';
import { loadEnvKey } from '../src/env.js';
import { recallNonAttendancePointQueueToListed } from '../src/erakekan.js';
import { canUseTasks, ensureTasksFeature, ensureTasksTestersDefaults } from '../src/features.js';
import { previewPointHomeMenuLabels, pointHomeKeyboard } from '../src/keyboards.js';
import { listPointMembers } from '../src/pointMembers.js';
import { clearTaskPointSessionsForUsers } from '../src/sessions.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(botRoot, 'data');
const pushMenus = process.argv.includes('--push-menus');
const dryMenusOnly = process.argv.includes('--dry-menus');

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function backupFile(rel: string): string | null {
  const src = path.join(dataDir, rel);
  if (!fs.existsSync(src)) return null;
  const dest = path.join(dataDir, `backup-${stamp()}-${rel}`);
  fs.copyFileSync(src, dest);
  return dest;
}

function approvedMembers() {
  return listPointMembers('approved');
}

async function main() {
  ensureTasksFeature();
  ensureTasksTestersDefaults();

  if (dryMenusOnly) {
    for (const member of approvedMembers()) {
      const preview = previewPointHomeMenuLabels(member.userId);
      console.log(
        JSON.stringify({
          userId: member.userId,
          name: member.name,
          canUseTasks: preview.canUseTasks,
          menu: preview.labels,
        })
      );
    }
    return;
  }

  const backups = [
    backupFile('erakekan.json'),
    backupFile('point-sessions.json'),
    backupFile('features.json'),
    backupFile('point-members.json'),
  ].filter(Boolean);
  console.log('backups:', backups);

  const { recalled } = recallNonAttendancePointQueueToListed();
  console.log(
    'recalled_to_listed:',
    recalled.map((row) => `${row.branchName}:${row.title} (${row.previousStatus}→listed)`)
  );

  const clearedSessions = clearTaskPointSessionsForUsers((userId) => !canUseTasks(userId));
  console.log('cleared_non_tester_task_sessions:', clearedSessions);

  const members = approvedMembers();
  console.log('menu_dry_check:');
  for (const member of members) {
    const preview = previewPointHomeMenuLabels(member.userId);
    console.log(
      `  ${member.name} (${member.userId}) tasks=${preview.canUseTasks ? 'ON' : 'OFF'} → ${preview.labels.join(' | ')}`
    );
  }

  if (!pushMenus) {
    console.log('skip menu push (pass --push-menus to DM attendance-only keyboards)');
    return;
  }

  const token = loadEnvKey('TELEGRAM_BOT_TOKEN') || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN missing');
  }
  const api = new TelegramApi(token);
  let sent = 0;
  let failed = 0;
  for (const member of members) {
    const text = canUseTasks(member.userId)
      ? 'مێنووی سەرەکی نوێکرایەوە (تێستەر — ئەرک هێشتا بەردەستە).'
      : 'مێنووی سەرەکی نوێکرایەوە — تەنها ئامادەبوون.';
    try {
      await api.sendMessage(member.userId, text, {
        reply_markup: pointHomeKeyboard({ userId: member.userId }),
      });
      sent += 1;
    } catch (error) {
      failed += 1;
      console.error('menu push failed', member.userId, member.name, error);
    }
  }
  console.log(`menu_push sent=${sent} failed=${failed}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
