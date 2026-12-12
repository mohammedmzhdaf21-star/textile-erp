import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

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
});
