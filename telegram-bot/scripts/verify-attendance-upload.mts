/**
 * Live verify: attendance upload against running :3099 camera server.
 * Uses a fresh registered employee who has NOT taken the attendance task,
 * posts with kind=before + real branch/work ids (the stale Mini App shape),
 * and confirms delivery into the linked attendance group.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signCameraToken } from '../src/webappAuth.js';
import {
  getZonedParts,
  hasCompletedAttendanceToday,
  listPendingAttendancePosts,
  readAttendanceStore,
  registerEmployee,
  resolveAttendanceChatId,
} from '../src/attendance.js';
import { findWork, isAttendanceWorkTitle, listBranches } from '../src/erakekan.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')];
    })
);

const botToken = env.TELEGRAM_BOT_TOKEN;
if (!botToken) {
  console.error('TELEGRAM_BOT_TOKEN missing');
  process.exit(1);
}

const testUserId = 900100 + Math.floor(Math.random() * 800);
registerEmployee({ userId: testUserId, name: `VerifyEmp${testUserId}` });

const branches = listBranches();
let branchId = '';
let workId = '';
for (const branch of branches) {
  for (const work of branch.works) {
    if (isAttendanceWorkTitle(work.title) && work.status === 'open' && !work.takenBy) {
      branchId = branch.id;
      workId = work.id;
      break;
    }
  }
  if (workId) break;
}
if (!branchId || !workId) {
  console.error('No open untaken attendance work found');
  process.exit(1);
}

const found = findWork(branchId, workId);
console.log(
  JSON.stringify({
    testUserId,
    branchId,
    workId,
    title: found?.work.title,
    status: found?.work.status,
    takenBy: found?.work.takenBy,
    alreadyDone: hasCompletedAttendanceToday(testUserId),
    dest: resolveAttendanceChatId(),
  })
);

// Realistic JPEG-ish payload (>1000 bytes)
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.alloc(4000, 0x42),
  Buffer.from([0xff, 0xd9]),
]);

const camToken = signCameraToken(
  { userId: testUserId, branchId, workId, kind: 'before' },
  botToken
);

const res = await fetch('http://127.0.0.1:3099/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    branchId,
    workId,
    kind: 'before', // stale Mini App shape that previously hit setBeforePhoto
    imageBase64: jpeg.toString('base64'),
    camToken,
    clientUploadId: `u_live_${Date.now().toString(36)}`,
  }),
});
const data = (await res.json()) as Record<string, unknown>;
console.log(
  JSON.stringify({
    http: res.status,
    ok: data.ok,
    kind: data.kind,
    created: data.created,
    delivered: data.delivered,
    error: data.error || null,
    message: typeof data.message === 'string' ? data.message.slice(0, 120) : null,
    takerError: /تەنها کەسی وەرگر/.test(JSON.stringify(data)),
  })
);

await new Promise((r) => setTimeout(r, 2500));
const { localDate } = getZonedParts();
const store = readAttendanceStore();
const completion = store.completions[localDate]?.[String(testUserId)];
const pending = listPendingAttendancePosts();
console.log(
  JSON.stringify({
    recorded: Boolean(completion),
    photo: completion?.photoPath ? path.basename(completion.photoPath) : null,
    pending: pending.length,
    workStillOpen: findWork(branchId, workId)?.work.status,
    workStillUntaken: findWork(branchId, workId)?.work.takenBy === null,
  })
);

if (!data.ok || data.kind !== 'attendance' || /تەنها کەسی وەرگر/.test(JSON.stringify(data))) {
  process.exit(2);
}
if (!completion) process.exit(3);
process.exit(pending.length > 0 ? 4 : 0);
