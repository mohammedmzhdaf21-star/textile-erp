import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONTROL_CB,
  POINT_CB,
  controlAssignBranchesInlineKeyboard,
  controlAssignWorksInlineKeyboard,
  parseControlCallback,
  parsePointCallback,
  pointAttendanceWorkBranchInlineKeyboard,
  pointBranchesInlineKeyboard,
  pointOpenWorkActionsKeyboard,
  pointOpenWorkBlockedKeyboard,
  pointWorksInlineKeyboard,
  truncateButtonText,
} from '../src/keyboards.js';
import type { Branch, WorkItem } from '../src/erakekan.js';

function openWork(
  id: string,
  title: string,
  taskType: WorkItem['taskType'] = 'optional'
): WorkItem {
  const now = new Date().toISOString();
  return {
    id,
    title,
    note: '',
    createdAt: now,
    status: 'open',
    taskType,
    assignedAt: now,
    takenBy: null,
    takenAt: null,
    beforePhotos: [],
    doneCheckedAt: null,
    afterPhotos: [],
    completedAt: null,
    groupAlbumPostedAt: null,
    revokedAt: null,
  };
}

describe('point bot inline keyboards', () => {
  it('truncates long button labels under Telegram limit', () => {
    const long = 'گ'.repeat(80);
    const truncated = truncateButtonText(long);
    assert.ok(truncated.length <= 64);
    assert.equal(truncated.endsWith('…'), true);
  });

  it('parses point callback payloads', () => {
    assert.deepEqual(parsePointCallback(POINT_CB.home), { kind: 'home' });
    assert.deepEqual(parsePointCallback(POINT_CB.branches), { kind: 'branches' });
    assert.deepEqual(parsePointCallback(POINT_CB.mine), { kind: 'mine' });
    assert.deepEqual(parsePointCallback(POINT_CB.branch('abc123')), {
      kind: 'branch',
      branchId: 'abc123',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.work('abc123', 'def456')), {
      kind: 'work',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.take('abc123', 'def456')), {
      kind: 'take',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.done('abc123', 'def456')), {
      kind: 'done',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.pause('abc123', 'def456')), {
      kind: 'pause',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.resume('abc123', 'def456')), {
      kind: 'resume',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.completeAfter('abc123', 'def456')), {
      kind: 'complete_after',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.deepEqual(
      parsePointCallback(POINT_CB.attendanceWorkBranch('2026-12-03', 'b1')),
      {
        kind: 'attendance_work_branch',
        localDate: '2026-12-03',
        branchId: 'b1',
      }
    );
    assert.equal(parsePointCallback('nope'), null);
  });

  it('builds attendance work-branch buttons with selected mark', () => {
    const branches: Branch[] = [
      {
        id: 'c1',
        name: 'C',
        createdAt: new Date().toISOString(),
        works: [],
      },
      {
        id: 'e1',
        name: 'E',
        createdAt: new Date().toISOString(),
        works: [],
      },
    ];
    const markup = pointAttendanceWorkBranchInlineKeyboard(branches, '2026-12-03', 'e1');
    assert.equal(markup.inline_keyboard.length, 2);
    assert.equal(markup.inline_keyboard[0]![0]!.callback_data, 'p:awb:2026-12-03:c1');
    assert.match(markup.inline_keyboard[1]![0]!.text, /✓/);
    assert.equal(markup.inline_keyboard[1]![0]!.callback_data, 'p:awb:2026-12-03:e1');
  });

  it('parses control assign callback payloads', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.assignBranches), {
      kind: 'assign_branches',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.assignBranch('b1')), {
      kind: 'assign_branch',
      branchId: 'b1',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.toggle('b1', 'w1')), {
      kind: 'toggle',
      branchId: 'b1',
      workId: 'w1',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.assignSelected('b1')), {
      kind: 'assign_selected',
      branchId: 'b1',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.assignAll('b1')), {
      kind: 'assign_all',
      branchId: 'b1',
    });
  });

  it('parses control revoke callback payloads', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.revokeBranches), {
      kind: 'revoke_branches',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.revokeBranch('b1')), {
      kind: 'revoke_branch',
      branchId: 'b1',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.revokePick('b1', 'w9')), {
      kind: 'revoke_pick',
      branchId: 'b1',
      workId: 'w9',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.revokeConfirm('b1', 'w9')), {
      kind: 'revoke_confirm',
      branchId: 'b1',
      workId: 'w9',
    });
  });

  it('parses renew-attendance callback payloads', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.renewAttendancePick(8122970338)), {
      kind: 'renew_attendance_pick',
      userId: 8122970338,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.renewAttendanceConfirm(7)), {
      kind: 'renew_attendance_confirm',
      userId: 7,
    });
  });

  it('parses send-reminder and point-member callback payloads', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.sendReminderSelf), {
      kind: 'send_reminder_self',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.sendReminderPick(42)), {
      kind: 'send_reminder_pick',
      userId: 42,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.sendReminderConfirm(42)), {
      kind: 'send_reminder_confirm',
      userId: 42,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.sendReminderAllAsk), {
      kind: 'send_reminder_all_ask',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.sendReminderAllConfirm), {
      kind: 'send_reminder_all_confirm',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointJoinAccept(99)), {
      kind: 'point_join_accept',
      userId: 99,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointJoinReject(99)), {
      kind: 'point_join_reject',
      userId: 99,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointMemberRemoveConfirm(7)), {
      kind: 'point_member_remove_confirm',
      userId: 7,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointMemberReapprove(7)), {
      kind: 'point_member_reapprove',
      userId: 7,
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointMemberRename(31986356)), {
      kind: 'point_member_rename',
      userId: 31986356,
    });
  });

  it('parses control points callback payloads', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsType('mandatory')), {
      kind: 'points_type',
      taskType: 'mandatory',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsType('optional')), {
      kind: 'points_type',
      taskType: 'optional',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsBranch('mandatory', 'b1')), {
      kind: 'points_branch',
      taskType: 'mandatory',
      branchId: 'b1',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsBranch('optional', 'C')), {
      kind: 'points_branch',
      taskType: 'optional',
      branchId: 'C',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsPick('b1', 'w2')), {
      kind: 'points_pick',
      branchId: 'b1',
      workId: 'w2',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsClear('b1', 'w2')), {
      kind: 'points_clear',
      branchId: 'b1',
      workId: 'w2',
    });
    assert.deepEqual(parseControlCallback(CONTROL_CB.pointsEmployee(42)), {
      kind: 'points_employee',
      userId: 42,
    });
  });

  it('builds branch and work inline buttons instead of a text list', () => {
    const works = [
      openWork('w1', 'Work A', 'optional'),
      openWork('w2', 'Work B', 'mandatory'),
    ];
    const branch: Branch = {
      id: 'b1',
      name: 'C',
      createdAt: new Date().toISOString(),
      works,
    };

    const branchesKb = pointBranchesInlineKeyboard([branch]);
    assert.equal(branchesKb.inline_keyboard[0]![0]!.callback_data, POINT_CB.branch('b1'));
    assert.match(branchesKb.inline_keyboard[0]![0]!.text, /C/);

    const worksKb = pointWorksInlineKeyboard(branch, works);
    assert.equal(worksKb.inline_keyboard.length, 3); // 2 works + nav row
    // Mandatory first
    assert.equal(worksKb.inline_keyboard[0]![0]!.callback_data, POINT_CB.work('b1', 'w2'));
    assert.match(worksKb.inline_keyboard[0]![0]!.text, /پێویست.*Work B/);
    assert.match(worksKb.inline_keyboard[1]![0]!.text, /ئارەزوومەندانە.*Work A/);
  });

  it('hides take button when the user already has an active task', () => {
    const takeKb = pointOpenWorkActionsKeyboard('b1', 'w1');
    assert.equal(takeKb.inline_keyboard[0]![0]!.callback_data, POINT_CB.take('b1', 'w1'));

    const blockedKb = pointOpenWorkBlockedKeyboard('b1');
    const labels = blockedKb.inline_keyboard.flat().map((button) => button.text);
    assert.equal(labels.some((text) => text.includes('وەرگرتنی ئەرک')), false);
    assert.equal(labels.includes('ئەرکەکانی من'), true);
  });

  it('assign picker counts every status and lists all 18 tasks', () => {
    const now = new Date().toISOString();
    const statuses = [
      'listed',
      'open',
      'taken',
      'before',
      'done_checked',
      'completed',
    ] as const;
    const works: WorkItem[] = Array.from({ length: 18 }, (_, i) => ({
      id: `w${i + 1}`,
      title: `ئەرک ${i + 1}`,
      note: '',
      createdAt: now,
      status: statuses[i % statuses.length]!,
      taskType: 'optional',
      assignedAt: null,
      takenBy: null,
      takenAt: null,
      beforePhotos: [],
      doneCheckedAt: null,
      afterPhotos: [],
      completedAt: null,
      groupAlbumPostedAt: null,
      revokedAt: null,
    }));
    const branch: Branch = {
      id: 'bC',
      name: 'C',
      createdAt: now,
      works,
    };

    const branchesKb = controlAssignBranchesInlineKeyboard([branch]);
    assert.match(branchesKb.inline_keyboard[0]![0]!.text, /C \(18 ئەرک\)/);

    const worksKb = controlAssignWorksInlineKeyboard(branch, works, []);
    // 18 task rows + send selected + send all + back
    assert.equal(worksKb.inline_keyboard.length, 21);
    assert.match(worksKb.inline_keyboard[19]![0]!.text, /ناردنی هەموو \(18\)/);
  });
});
