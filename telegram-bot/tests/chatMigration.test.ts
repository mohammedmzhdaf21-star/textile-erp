import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { TelegramApiError } from '../src/api.js';

describe('group → supergroup chat migration', () => {
  it('extracts migrate_to_chat_id from TelegramApiError', async () => {
    const mod = await import('../src/chatMigration.js');
    const err = new TelegramApiError(
      'sendPhoto',
      'Bad Request: group chat was upgraded to a supergroup chat',
      { errorCode: 400, parameters: { migrate_to_chat_id: -1005727064139 } }
    );
    assert.equal(mod.extractMigrateToChatId(err), '-1005727064139');
    assert.equal(mod.isGroupUpgradedError(err), true);
  });

  it('rewrites attendance store and retries once with new chat id', async () => {
    const store = await import('../src/store.js');
    const mod = await import('../src/chatMigration.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-mig-'));
    const attPath = path.join(tmp, 'attendance-group.json');
    const linkedPath = path.join(tmp, 'linked-group.json');
    store.setAttendanceGroupStorePathForTests(attPath);
    store.setLinkedGroupStorePathForTests(linkedPath);
    try {
      store.writeAttendanceGroup({
        chatId: '-5500100155',
        title: 'هاتن بۆ دەوام',
        type: 'group',
        linkedAt: '2026-12-06T00:00:00.000Z',
      });
      store.writeLinkedGroup({
        chatId: '-1005880870792',
        title: 'Point (kutali Mzhda)',
        type: 'supergroup',
        linkedAt: '2026-12-06T00:00:00.000Z',
      });

      const migrated = mod.migrateStoredGroupChatId('-5500100155', '-1005727064139');
      assert.ok(migrated);
      assert.equal(migrated!.kind, 'attendance');
      assert.equal(migrated!.next.chatId, '-1005727064139');
      assert.equal(store.readAttendanceGroup()?.chatId, '-1005727064139');
      assert.equal(store.readLinkedGroup()?.chatId, '-1005880870792');

      // Reset stale id to exercise retry wrapper.
      store.writeAttendanceGroup({
        chatId: '-5500100155',
        title: 'هاتن بۆ دەوام',
        type: 'group',
        linkedAt: '2026-12-06T00:00:00.000Z',
      });
      const calls: string[] = [];
      const result = await mod.withGroupChatMigration('-5500100155', async (id) => {
        calls.push(id);
        if (id === '-5500100155') {
          throw new TelegramApiError(
            'sendMessage',
            'Bad Request: group chat was upgraded to a supergroup chat',
            { errorCode: 400, parameters: { migrate_to_chat_id: -1005727064139 } }
          );
        }
        return 'ok';
      });
      assert.equal(result, 'ok');
      assert.deepEqual(calls, ['-5500100155', '-1005727064139']);
      assert.equal(store.readAttendanceGroup()?.chatId, '-1005727064139');
    } finally {
      store.setAttendanceGroupStorePathForTests(null);
      store.setLinkedGroupStorePathForTests(null);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
