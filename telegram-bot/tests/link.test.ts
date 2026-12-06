import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LINK_PAYLOAD,
  buildStartGroupUrl,
  extractCommandPayload,
  isGroupChat,
  toLinkedGroup,
} from '../src/link.js';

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
});
