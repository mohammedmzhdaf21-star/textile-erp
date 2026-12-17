import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  LINK_PAYLOAD,
  buildStartGroupUrl,
  extractCommandPayload,
  helpText,
  isGroupChat,
  toLinkedGroup,
} from '../src/link.js';
import { getStorePath, readLinkedGroup } from '../src/store.js';

describe('standalone telegram link helpers', () => {
  it('builds a startgroup deep link for BotFather bots', () => {
    assert.equal(buildStartGroupUrl('MyShopBot'), `https://t.me/MyShopBot?startgroup=${LINK_PAYLOAD}`);
    assert.equal(buildStartGroupUrl('@MyShopBot'), `https://t.me/MyShopBot?startgroup=${LINK_PAYLOAD}`);
  });

  it('parses bot commands with optional username and payload', () => {
    assert.deepEqual(extractCommandPayload('/start link', 'MyShopBot'), {
      command: 'start',
      payload: 'link',
    });
    assert.deepEqual(extractCommandPayload('/link@MyShopBot', 'MyShopBot'), {
      command: 'link',
      payload: null,
    });
    assert.equal(extractCommandPayload('hello'), null);
  });

  it('only treats groups and supergroups as linkable chats', () => {
    assert.equal(isGroupChat('group'), true);
    assert.equal(isGroupChat('supergroup'), true);
    assert.equal(isGroupChat('private'), false);
  });

  it('maps a Telegram chat into a linked-group record', () => {
    const linked = toLinkedGroup({
      id: -100123,
      type: 'supergroup',
      title: 'Ops Room',
    });
    assert.equal(linked.chatId, '-100123');
    assert.equal(linked.title, 'Ops Room');
    assert.equal(linked.type, 'supergroup');
    assert.ok(linked.linkedAt);
  });

  it('help text explains report-group /link steps', () => {
    const text = helpText('Kutalimzhdapoint_bot', null);
    assert.match(text, /گرووپی ڕاپۆرت/);
    assert.match(text, /\/link/);
    assert.match(text, /@Kutalimzhdapoint_bot/);
  });

  it('falls back to TELEGRAM_REPORT_GROUP_CHAT_ID when no linked-group.json', () => {
    const storePath = getStorePath();
    const parked = `${storePath}.test-park-${process.pid}`;
    const hadLive = fs.existsSync(storePath);
    const prevId = process.env.TELEGRAM_REPORT_GROUP_CHAT_ID;
    const prevTitle = process.env.TELEGRAM_REPORT_GROUP_TITLE;
    try {
      // Park live binding instead of deleting — bot may rewrite it concurrently.
      if (hadLive) fs.renameSync(storePath, parked);
      process.env.TELEGRAM_REPORT_GROUP_CHAT_ID = '-100999888777';
      process.env.TELEGRAM_REPORT_GROUP_TITLE = 'Invite report group';
      const linked = readLinkedGroup();
      assert.ok(linked);
      assert.equal(linked!.chatId, '-100999888777');
      assert.equal(linked!.title, 'Invite report group');
    } finally {
      if (prevId === undefined) delete process.env.TELEGRAM_REPORT_GROUP_CHAT_ID;
      else process.env.TELEGRAM_REPORT_GROUP_CHAT_ID = prevId;
      if (prevTitle === undefined) delete process.env.TELEGRAM_REPORT_GROUP_TITLE;
      else process.env.TELEGRAM_REPORT_GROUP_TITLE = prevTitle;
      // Prefer whatever the live bot wrote during the test; else restore parked file.
      if (!fs.existsSync(storePath) && fs.existsSync(parked)) {
        fs.renameSync(parked, storePath);
      } else if (fs.existsSync(parked)) {
        fs.unlinkSync(parked);
      }
    }
  });
});
