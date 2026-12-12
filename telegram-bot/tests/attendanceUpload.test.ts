import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { signCameraToken } from '../src/webappAuth.js';

const BOT_TOKEN = 'test-bot-token-attendance-upload';
const tinyJpegBase64 = Buffer.alloc(1200, 0xff).toString('base64');

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const addr = probe.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
    probe.on('error', reject);
  });
}

describe('attendance camera upload bypasses before-photo ownership', () => {
  let erakekanPath = '';
  let attendancePath = '';
  let membersPath = '';
  let server: http.Server | null = null;
  let port = 0;
  let branchId = '';
  let workId = '';

  before(async () => {
    const stamp = `${process.pid}-${Date.now()}`;
    erakekanPath = path.join(os.tmpdir(), `erakekan-att-up-${stamp}.json`);
    attendancePath = path.join(os.tmpdir(), `attendance-up-${stamp}.json`);
    membersPath = path.join(os.tmpdir(), `point-members-up-${stamp}.json`);

    const erakekan = await import('../src/erakekan.js');
    const attendance = await import('../src/attendance.js');
    const members = await import('../src/pointMembers.js');
    erakekan.setErakekanStorePathForTests(erakekanPath);
    attendance.setAttendanceStorePathForTests(attendancePath);
    members.setPointMembersStorePathForTests(membersPath);

    erakekan.addBranch('E');
    const created = erakekan.addWork(
      'E',
      'کاتژمێر 9:00 ی بەیانی لە دەوام بیت',
      '',
      'mandatory'
    );
    erakekan.assignWorksToPoint('E', [created.work.id]);
    branchId = created.branch.id;
    workId = created.work.id;

    attendance.registerEmployee({ userId: 42, name: 'Employee' });
    members.ensurePointMembersGrandfathered(new Date('2026-12-08T00:00:00.000Z'));

    const { startCameraServer, shouldHandleAsAttendanceUpload } = await import(
      '../src/cameraServer.js'
    );
    assert.equal(shouldHandleAsAttendanceUpload('before', branchId, workId), true);
    assert.equal(shouldHandleAsAttendanceUpload('attendance', 'att', '2026-12-06'), true);

    const api = {
      sendPhoto: async () => ({ message_id: 1 }),
      sendMessage: async () => ({ message_id: 2 }),
    };

    port = await freePort();
    server = startCameraServer({
      port,
      botToken: BOT_TOKEN,
      api: api as any,
      publicBaseUrl: 'https://example.test/telegram-camera',
    });
    await new Promise((r) => setTimeout(r, 250));
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    const erakekan = await import('../src/erakekan.js');
    const attendance = await import('../src/attendance.js');
    const members = await import('../src/pointMembers.js');
    erakekan.setErakekanStorePathForTests(null);
    attendance.setAttendanceStorePathForTests(null);
    members.setPointMembersStorePathForTests(null);
    for (const p of [erakekanPath, attendancePath, membersPath]) {
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    }
  });

  async function postUpload(body: Record<string, unknown>) {
    const res = await fetch(`http://127.0.0.1:${port}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as Record<string, unknown>;
    return { status: res.status, data };
  }

  it('accepts attendance upload from registered employee who never took the task', async () => {
    // Stale Mini App URL shape that previously hit setBeforePhoto ownership error.
    const camToken = signCameraToken(
      { userId: 42, branchId, workId, kind: 'before' },
      BOT_TOKEN
    );
    const { status, data } = await postUpload({
      branchId,
      workId,
      kind: 'before',
      imageBase64: tinyJpegBase64,
      camToken,
      clientUploadId: 'u_att_ok',
    });
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.kind, 'attendance');
    assert.equal(data.created, true);
    assert.match(String(data.message || ''), /سێڵفی ئامادەبوون/);
    assert.doesNotMatch(JSON.stringify(data), /تەنها کەسی وەرگر/);

    const attendance = await import('../src/attendance.js');
    assert.equal(attendance.hasCompletedAttendanceToday(42), true);

    // Work must stay open / untaken — selfie is outside take flow.
    const erakekan = await import('../src/erakekan.js');
    const found = erakekan.findWork(branchId, workId);
    assert.ok(found);
    assert.equal(found!.work.status, 'open');
    assert.equal(found!.work.takenBy, null);
  });

  it('rejects non-approved user before attendance registration check', async () => {
    const camToken = signCameraToken(
      { userId: 777, branchId: 'att', workId: '2026-12-06', kind: 'attendance' },
      BOT_TOKEN
    );
    const { status, data } = await postUpload({
      branchId: 'att',
      workId: '2026-12-06',
      kind: 'attendance',
      imageBase64: tinyJpegBase64,
      camToken,
      clientUploadId: 'u_stranger',
    });
    assert.equal(status, 403);
    assert.equal(data.ok, false);
    assert.match(String(data.error || ''), /دەستگەیشتن|قبوڵ/);
    assert.doesNotMatch(String(data.error || ''), /تەنها کەسی وەرگر/);
  });

  it('accepts explicit kind=attendance for registered approved employee', async () => {
    const attendance = await import('../src/attendance.js');
    const members = await import('../src/pointMembers.js');
    attendance.registerEmployee({ userId: 55, name: 'NewEmp' });
    members.upsertPendingAccessRequest({
      userId: 55,
      name: 'NewEmp',
      now: new Date('2026-12-08T01:00:00.000Z'),
    });
    members.acceptPointMember(55, 1, new Date('2026-12-08T01:01:00.000Z'));
    const camToken = signCameraToken(
      { userId: 55, branchId: 'att', workId: '2026-12-06', kind: 'attendance' },
      BOT_TOKEN
    );
    const { status, data } = await postUpload({
      branchId: 'att',
      workId: '2026-12-06',
      kind: 'attendance',
      imageBase64: tinyJpegBase64,
      camToken,
      clientUploadId: 'u_att_55',
    });
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.kind, 'attendance');
  });
});
