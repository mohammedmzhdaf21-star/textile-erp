import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseControlCallback } from '../src/keyboards.js';

describe('absent reports store (Info bot)', () => {
  it('saves and lists reports from tracking start only', async () => {
    const reports = await import('../src/absentReports.js');
    const stamp = `${process.pid}-${Date.now()}`;
    const tmp = path.join(os.tmpdir(), `absent-reports-${stamp}.json`);
    reports.setAbsentReportsStorePathForTests(tmp);
    try {
      reports.saveAbsentReport({
        localDate: '2026-12-09',
        absentees: [
          { userId: 1, name: 'Ali' },
          { userId: 2, name: 'Ayoub' },
        ],
        notified: true,
      });
      reports.saveAbsentReport({
        localDate: '2026-12-09',
        absentees: [{ userId: 1, name: 'Ali' }],
        notified: true,
      });
      const listed = reports.listAbsentReports({ sinceDate: '2026-12-09' });
      assert.equal(listed.length, 1);
      assert.equal(listed[0]!.absentees.length, 1);
      assert.equal(listed[0]!.absentees[0]!.name, 'Ali');
      const text = reports.formatAbsentReportsList(listed);
      assert.match(text, /مێژووی غایبان/);
      assert.match(text, /2026-12-09/);
      assert.match(text, /Ali/);
    } finally {
      reports.setAbsentReportsStorePathForTests(null);
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  });

  it('uses Dec 9 → Jan 1 as the first window, then calendar months', async () => {
    const reports = await import('../src/absentReports.js');
    const first = reports.firstAbsentHistoryWindow();
    assert.equal(first.startDate, '2026-12-09');
    assert.equal(first.endDate, '2027-01-01');
    assert.equal(first.isFirst, true);

    assert.deepEqual(reports.currentAbsentHistoryWindow('2026-12-16'), first);
    assert.deepEqual(reports.currentAbsentHistoryWindow('2026-12-31'), first);

    const january = reports.currentAbsentHistoryWindow('2027-01-01');
    assert.equal(january.startDate, '2027-01-01');
    assert.equal(january.endDate, '2027-02-01');
    assert.equal(january.isFirst, false);

    const february = reports.shiftAbsentHistoryWindow(january, 1);
    assert.equal(february?.startDate, '2027-02-01');
    assert.equal(february?.endDate, '2027-03-01');

    const backToJanuary = reports.shiftAbsentHistoryWindow(february!, -1);
    assert.equal(backToJanuary?.startDate, '2027-01-01');
    const backToFirst = reports.shiftAbsentHistoryWindow(january, -1);
    assert.equal(backToFirst?.startDate, '2026-12-09');
    assert.equal(reports.shiftAbsentHistoryWindow(first, -1), null);
  });

  it('lists only the selected inclusive window, including the shared boundary day', async () => {
    const reports = await import('../src/absentReports.js');
    const stamp = `${process.pid}-${Date.now()}`;
    const tmp = path.join(os.tmpdir(), `absent-reports-window-${stamp}.json`);
    reports.setAbsentReportsStorePathForTests(tmp);
    try {
      for (const localDate of [
        '2026-12-08',
        '2026-12-09',
        '2026-12-16',
        '2027-01-01',
        '2027-01-02',
        '2027-02-01',
      ]) {
        reports.saveAbsentReport({
          localDate,
          absentees: [{ userId: 1, name: localDate }],
          notified: true,
        });
      }
      const first = reports.listAbsentReportsForWindow(reports.firstAbsentHistoryWindow());
      assert.deepEqual(
        first.map((row) => row.localDate),
        ['2027-01-01', '2026-12-16', '2026-12-09']
      );
      const january = reports.listAbsentReportsForWindow(
        reports.calendarAbsentHistoryWindow(2027, 1)
      );
      assert.deepEqual(
        january.map((row) => row.localDate),
        ['2027-02-01', '2027-01-02', '2027-01-01']
      );
      const text = reports.formatAbsentReportsList(first, reports.firstAbsentHistoryWindow());
      assert.match(text, /ماوە: 2026-12-09 تا 2027-01-01/);
      assert.match(text, /هەردوو بەرواری دەستپێک و کۆتایی/);
      assert.match(text, /2026-12-16/);
      assert.doesNotMatch(text, /2027-01-02/);
    } finally {
      reports.setAbsentReportsStorePathForTests(null);
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  });

  it('parses previous/next absent-history month callbacks', () => {
    assert.deepEqual(parseControlCallback('c:ahp:2027-01-01'), {
      kind: 'absent_history_prev',
      startDate: '2027-01-01',
    });
    assert.deepEqual(parseControlCallback('c:ahn:2026-12-09'), {
      kind: 'absent_history_next',
      startDate: '2026-12-09',
    });
  });
});
