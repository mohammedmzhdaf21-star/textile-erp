import type { TelegramUpdate, TelegramUser } from './types.js';

type ApiResponse<T> = {
  ok: boolean;
  description?: string;
  result?: T;
};

export class TelegramApi {
  constructor(private readonly token: string) {}

  private async call<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const response = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });

    let payload: ApiResponse<T>;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      throw new Error(`Telegram ${method} returned a non-JSON response`);
    }

    if (!response.ok || !payload.ok || payload.result === undefined) {
      throw new Error(payload.description || `Telegram ${method} failed`);
    }

    return payload.result;
  }

  getMe() {
    return this.call<TelegramUser>('getMe');
  }

  getUpdates(offset?: number) {
    return this.call<TelegramUpdate[]>('getUpdates', {
      timeout: 30,
      offset,
      allowed_updates: ['message', 'my_chat_member'],
    });
  }

  sendMessage(
    chatId: number | string,
    text: string,
    options?: {
      reply_markup?: Record<string, unknown>;
    }
  ) {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      ...(options?.reply_markup ? { reply_markup: options.reply_markup } : {}),
    });
  }
}
