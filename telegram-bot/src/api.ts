import type { TelegramUpdate, TelegramUser } from './types.js';

type ApiResponse<T> = {
  ok: boolean;
  description?: string;
  result?: T;
};

export class TelegramApi {
  constructor(private readonly token: string) {}

  private async call<T>(
    method: string,
    body?: Record<string, unknown>,
    timeoutMs = 20000
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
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
    } finally {
      clearTimeout(timer);
    }
  }

  getMe() {
    return this.call<TelegramUser>('getMe');
  }

  getUpdates(offset?: number) {
    // Keep Telegram long-poll under our AbortController budget.
    return this.call<TelegramUpdate[]>(
      'getUpdates',
      {
        timeout: 25,
        offset,
        allowed_updates: ['message', 'my_chat_member', 'callback_query'],
      },
      35000
    );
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

  /** Send a local image buffer as a chat photo (multipart). */
  async sendPhoto(
    chatId: number | string,
    photo: Buffer,
    options?: {
      caption?: string;
      filename?: string;
      reply_markup?: Record<string, unknown>;
    }
  ) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append(
      'photo',
      new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }),
      options?.filename || 'before.jpg'
    );
    if (options?.caption) form.append('caption', options.caption);
    if (options?.reply_markup) {
      form.append('reply_markup', JSON.stringify(options.reply_markup));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      let payload: ApiResponse<unknown>;
      try {
        payload = (await response.json()) as ApiResponse<unknown>;
      } catch {
        throw new Error('Telegram sendPhoto returned a non-JSON response');
      }
      if (!response.ok || !payload.ok) {
        throw new Error(payload.description || 'Telegram sendPhoto failed');
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  answerCallbackQuery(callbackQueryId: string, text?: string) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  editMessageText(
    chatId: number | string,
    messageId: number,
    text: string,
    options?: {
      reply_markup?: Record<string, unknown>;
    }
  ) {
    return this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      disable_web_page_preview: true,
      ...(options?.reply_markup ? { reply_markup: options.reply_markup } : {}),
    });
  }

  getFile(fileId: string) {
    return this.call<{ file_id: string; file_unique_id: string; file_path?: string; file_size?: number }>(
      'getFile',
      { file_id: fileId }
    );
  }

  async downloadFile(filePath: string): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(
        `https://api.telegram.org/file/bot${this.token}/${filePath}`,
        { signal: controller.signal }
      );
      if (!response.ok) {
        throw new Error(`Failed to download Telegram file (${response.status})`);
      }
      const arrayBuffer = await response.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } finally {
      clearTimeout(timer);
    }
  }
}
