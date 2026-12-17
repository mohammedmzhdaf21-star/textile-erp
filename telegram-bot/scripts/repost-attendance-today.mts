import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from '../src/api.js';
import {
  backfillAttendanceNames,
  repostTodayAttendanceSelfies,
} from '../src/attendanceNotify.js';
import { listTodayCompletions, readAttendanceStore } from '../src/attendance.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, '.env'), 'utf8')
    .split(/\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')];
    })
);

const api = new TelegramApi(env.TELEGRAM_BOT_TOKEN);
const named = await backfillAttendanceNames(api);
console.log(JSON.stringify({ backfilledNames: named, beforeRepost: listTodayCompletions().map((c) => ({
  userId: c.userId,
  name: c.name,
  groupPostedAt: c.groupPostedAt || null,
  photo: c.photoPath ? path.basename(c.photoPath) : null,
})) }, null, 2));

const result = await repostTodayAttendanceSelfies(api);
console.log(JSON.stringify({ repost: result, after: listTodayCompletions().map((c) => ({
  userId: c.userId,
  name: c.name,
  groupPostedAt: c.groupPostedAt || null,
})), pending: readAttendanceStore().pendingPosts.length }, null, 2));
