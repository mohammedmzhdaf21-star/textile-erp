import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { TelegramApi } from './api.js';
import { StandaloneTelegramBot } from './bot.js';
import { buildStartGroupUrl } from './link.js';
import { getStorePath, readLinkedGroup } from './store.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(rootDir, '.env');

function loadBotToken(): string | null {
  dotenv.config({ path: envPath });
  const fromEnv = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (fromEnv) return fromEnv;

  // Some runtimes scrub secret-looking keys from dotenv; fall back to a direct read.
  try {
    if (!fs.existsSync(envPath)) return null;
    const match = fs.readFileSync(envPath, 'utf8').match(/^\s*TELEGRAM_BOT_TOKEN\s*=\s*(.*)$/m);
    if (!match) return null;
    return match[1].trim().replace(/^['"]|['"]$/g, '') || null;
  } catch {
    return null;
  }
}

async function main() {
  const token = loadBotToken();
  if (!token) {
    console.error('Missing TELEGRAM_BOT_TOKEN.');
    console.error('1. Open Telegram and message @BotFather');
    console.error('2. Send /newbot and follow the prompts');
    console.error('3. Copy the token into telegram-bot/.env (see .env.example)');
    process.exit(1);
  }

  const api = new TelegramApi(token);
  const me = await api.getMe();
  if (!me.is_bot || !me.username) {
    throw new Error('Token is valid but did not return a bot username');
  }

  const bot = new StandaloneTelegramBot(api, {
    id: me.id,
    username: me.username,
    firstName: me.first_name,
  });

  const startGroupUrl = buildStartGroupUrl(me.username);
  const linked = readLinkedGroup();

  console.log('Standalone Telegram bot is running (not linked to Textile ERP).');
  console.log(`Bot: @${me.username} (${me.first_name})`);
  console.log(`Create / link a group: ${startGroupUrl}`);
  console.log(`Linked-group store: ${getStorePath()}`);
  if (linked) {
    console.log(`Already linked: ${linked.title} (${linked.chatId})`);
  } else {
    console.log('No group linked yet. Open the URL above in Telegram to create or pick a group.');
  }

  let offset: number | undefined;
  for (;;) {
    try {
      const updates = await api.getUpdates(offset);
      for (const update of updates) {
        offset = update.update_id + 1;
        try {
          await bot.handleUpdate(update);
        } catch (error) {
          console.error('Failed to handle update', update.update_id, error);
        }
      }
    } catch (error) {
      console.error('Polling error, retrying in 3s:', error);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
