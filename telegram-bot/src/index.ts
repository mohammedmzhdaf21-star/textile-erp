import { TelegramApi } from './api.js';
import { StandaloneTelegramBot } from './bot.js';
import { ControlTelegramBot } from './controlBot.js';
import { loadEnvKey } from './env.js';
import { getFeaturesPath, listFeatures } from './features.js';
import { buildStartGroupUrl } from './link.js';
import { getStorePath, readLinkedGroup } from './store.js';
import type { TelegramUpdate } from './types.js';

async function pollBot(
  label: string,
  api: TelegramApi,
  handleUpdate: (update: TelegramUpdate) => Promise<void>
) {
  let offset: number | undefined;
  for (;;) {
    try {
      const updates = await api.getUpdates(offset);
      for (const update of updates) {
        offset = update.update_id + 1;
        try {
          await handleUpdate(update);
        } catch (error) {
          console.error(`[${label}] Failed to handle update`, update.update_id, error);
        }
      }
    } catch (error) {
      console.error(`[${label}] Polling error, retrying in 3s:`, error);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function main() {
  const mainToken = loadEnvKey('TELEGRAM_BOT_TOKEN');
  if (!mainToken) {
    console.error('Missing TELEGRAM_BOT_TOKEN.');
    console.error('1. Open Telegram and message @BotFather');
    console.error('2. Send /newbot and follow the prompts');
    console.error('3. Copy the token into telegram-bot/.env (see .env.example)');
    process.exit(1);
  }

  const mainApi = new TelegramApi(mainToken);
  const mainMe = await mainApi.getMe();
  if (!mainMe.is_bot || !mainMe.username) {
    throw new Error('Main bot token is valid but did not return a bot username');
  }

  const mainBot = new StandaloneTelegramBot(mainApi, {
    id: mainMe.id,
    username: mainMe.username,
    firstName: mainMe.first_name,
  });

  const startGroupUrl = buildStartGroupUrl(mainMe.username);
  const linked = readLinkedGroup();
  const features = listFeatures();

  console.log('Standalone Telegram bots are running (not linked to Textile ERP).');
  console.log(`Main bot: @${mainMe.username} (${mainMe.first_name})`);
  console.log(`Create / link a group: ${startGroupUrl}`);
  console.log(`Linked-group store: ${getStorePath()}`);
  console.log(`Features store: ${getFeaturesPath()} (${features.length} features)`);
  if (linked) {
    console.log(`Already linked: ${linked.title} (${linked.chatId})`);
  } else {
    console.log('No group linked yet. Open the URL above in Telegram to create or pick a group.');
  }

  const pollers: Array<Promise<void>> = [
    pollBot('main', mainApi, (update) => mainBot.handleUpdate(update)),
  ];

  const controlToken = loadEnvKey('TELEGRAM_CONTROL_BOT_TOKEN');
  if (controlToken) {
    const controlApi = new TelegramApi(controlToken);
    const controlMe = await controlApi.getMe();
    if (!controlMe.is_bot || !controlMe.username) {
      throw new Error('Control bot token is valid but did not return a bot username');
    }

    const controlBot = new ControlTelegramBot(
      controlApi,
      {
        id: controlMe.id,
        username: controlMe.username,
        firstName: controlMe.first_name,
      },
      mainMe.username
    );

    console.log(`Control bot: @${controlMe.username}`);
    console.log(`Open a private chat with @${controlMe.username} to /add /remove /info features.`);
    pollers.push(pollBot('control', controlApi, (update) => controlBot.handleUpdate(update)));
  } else {
    console.log('Control bot: not configured yet (set TELEGRAM_CONTROL_BOT_TOKEN in .env).');
  }

  await Promise.all(pollers);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
