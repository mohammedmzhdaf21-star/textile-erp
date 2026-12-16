import net from 'node:net';
import { Agent, setGlobalDispatcher } from 'undici';
import {
  recordOutboundFromSendResult,
  type OutboundKind,
} from './outboundMessages.js';
import type { TelegramMessage, TelegramUpdate, TelegramUser } from './types.js';

/**
 * Node Happy Eyeballs defaults to a 250ms per-family attempt timeout.
 * Vultr → api.telegram.org RTT is ~270ms and IPv6 is unreachable, so the
 * default aborts a working IPv4 connect and both bots stop polling.
 */
export const TELEGRAM_AUTOSELECT_ATTEMPT_TIMEOUT_MS = 3000;
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
  net.setDefaultAutoSelectFamilyAttemptTimeout(TELEGRAM_AUTOSELECT_ATTEMPT_TIMEOUT_MS);
}

type ApiResponse<T> = {
  ok: boolean;
  description?: string;
  result?: T;
  error_code?: number;
  parameters?: { migrate_to_chat_id?: number; retry_after?: number };
};

/** Telegram API failure that preserves `parameters` (e.g. migrate_to_chat_id). */
export class TelegramApiError extends Error {
  readonly method: string;
  readonly errorCode: number | null;
  readonly parameters: { migrate_to_chat_id?: number; retry_after?: number } | undefined;

  constructor(
    method: string,
    description: string,
    opts?: { errorCode?: number; parameters?: { migrate_to_chat_id?: number; retry_after?: number } }
  ) {
    super(description);
    this.name = 'TelegramApiError';
    this.method = method;
    this.errorCode = opts?.errorCode ?? null;
    this.parameters = opts?.parameters;
  }
}

/** Longer connect timeout than undici's 10s default — Cloud VMs often hit ConnectTimeout to api.telegram.org. */
const telegramAgent = new Agent({
  connect: { timeout: 30_000, family: 4 },
  headersTimeout: 120_000,
  bodyTimeout: 120_000,
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
});
setGlobalDispatcher(telegramAgent);

function isTransientTelegramNetworkError(error: unknown): boolean {
  const err = error as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const detail = `${err?.name || ''} ${err?.message || ''} ${err?.cause?.code || ''} ${err?.cause?.message || ''}`;
  return /fetch failed|ConnectTimeout|UND_ERR_CONNECT_TIMEOUT|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket|network/i.test(
    detail
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TelegramApi {
  constructor(private readonly token: string) {}

  private async call<T>(
    method: string,
    body?: Record<string, unknown>,
    timeoutMs = 20000,
    retries = 3
  ): Promise<T> {
    let lastError: unknown;
    const attempts = Math.max(1, retries);
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
          // Node fetch accepts undici Dispatcher
          dispatcher: telegramAgent,
        } as RequestInit);

        let payload: ApiResponse<T>;
        try {
          payload = (await response.json()) as ApiResponse<T>;
        } catch {
          throw new Error(`Telegram ${method} returned a non-JSON response`);
        }

        if (!response.ok || !payload.ok || payload.result === undefined) {
          throw new TelegramApiError(
            method,
            payload.description || `Telegram ${method} failed`,
            {
              errorCode: payload.error_code,
              parameters: payload.parameters,
            }
          );
        }

        return payload.result;
      } catch (error) {
        lastError = error;
        const aborted =
          (error as { name?: string })?.name === 'AbortError' ||
          /aborted|AbortError/i.test(String((error as Error)?.message || error));
        // getUpdates long-poll aborts are expected — do not burn retries on them.
        if (method === 'getUpdates' && aborted) throw error;
        if (!isTransientTelegramNetworkError(error) || attempt >= attempts) throw error;
        const waitMs = 500 * attempt;
        console.error(
          `[telegram] ${method} transient network error (attempt ${attempt}/${attempts}), retry in ${waitMs}ms`
        );
        await sleep(waitMs);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  getMe() {
    return this.call<TelegramUser>('getMe');
  }

  /** Private chats return first/last/username; groups return title/type. */
  getChat(chatId: number | string) {
    return this.call<{
      id: number;
      type: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    }>('getChat', { chat_id: chatId });
  }

  deleteWebhook(dropPendingUpdates = false) {
    return this.call<boolean>('deleteWebhook', {
      drop_pending_updates: dropPendingUpdates,
    });
  }

  getUpdates(offset?: number) {
    // Telegram long-poll `timeout` is seconds the server may hold the request.
    // Client abort must be comfortably above that — a tight 35s budget was
    // aborting healthy polls on slow paths and leaving Point silent for minutes.
    // retries=1: outer poll loop already backs off on network errors.
    return this.call<TelegramUpdate[]>(
      'getUpdates',
      {
        timeout: 50,
        offset,
        allowed_updates: ['message', 'my_chat_member', 'callback_query'],
      },
      90000,
      1
    );
  }

  async sendMessage(
    chatId: number | string,
    text: string,
    options?: {
      reply_markup?: Record<string, unknown>;
      /** When set, persist message_id for later scrub / audit. */
      track?: { kind: OutboundKind };
    }
  ): Promise<TelegramMessage> {
    const result = await this.call<TelegramMessage>('sendMessage', {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      ...(options?.reply_markup ? { reply_markup: options.reply_markup } : {}),
    });
    if (options?.track) {
      recordOutboundFromSendResult(chatId, result, options.track.kind, text);
    }
    return result;
  }

  forwardMessage(
    toChatId: number | string,
    fromChatId: number | string,
    messageId: number,
    options?: { disable_notification?: boolean }
  ) {
    return this.call<TelegramMessage>('forwardMessage', {
      chat_id: toChatId,
      from_chat_id: fromChatId,
      message_id: messageId,
      disable_notification: options?.disable_notification !== false,
    });
  }

  deleteMessage(chatId: number | string, messageId: number) {
    return this.call<boolean>('deleteMessage', {
      chat_id: chatId,
      message_id: messageId,
    });
  }

  /** Telegram allows up to 100 ids per call. */
  deleteMessages(chatId: number | string, messageIds: number[]) {
    const unique = [...new Set(messageIds.map((id) => Math.trunc(id)).filter((id) => id > 0))];
    if (unique.length === 0) return Promise.resolve(true);
    return this.call<boolean>('deleteMessages', {
      chat_id: chatId,
      message_ids: unique.slice(0, 100),
    });
  }

  /**
   * Send a local image buffer as a chat photo.
   * Uses manual multipart — more reliable than undici FormData+Blob on some Node builds.
   */
  async sendPhoto(
    chatId: number | string,
    photo: Buffer,
    options?: {
      caption?: string;
      filename?: string;
      reply_markup?: Record<string, unknown>;
      track?: { kind: OutboundKind };
    }
  ) {
    const filename = options?.filename || 'photo.jpg';
    const contentType = /\.png$/i.test(filename)
      ? 'image/png'
      : /\.webp$/i.test(filename)
        ? 'image/webp'
        : 'image/jpeg';
    const boundary = `----TextileBotBoundary${Date.now()}${Math.random().toString(16).slice(2)}`;
    const chunks: Buffer[] = [];
    const push = (value: string | Buffer) => {
      chunks.push(typeof value === 'string' ? Buffer.from(value, 'utf8') : value);
    };

    push(`--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`);
    if (options?.caption) {
      push(
        `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${options.caption}\r\n`
      );
    }
    if (options?.reply_markup) {
      push(
        `--${boundary}\r\nContent-Disposition: form-data; name="reply_markup"\r\n\r\n${JSON.stringify(options.reply_markup)}\r\n`
      );
    }
    push(
      `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`
    );
    push(photo);
    push(`\r\n--${boundary}--\r\n`);

    // Uint8Array body — do not set Content-Length manually; undici rejects
    // mismatched/duplicate length headers on Buffer bodies (UND_ERR_INVALID_ARG).
    const body = new Uint8Array(Buffer.concat(chunks));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendPhoto`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body,
        signal: controller.signal,
        dispatcher: telegramAgent,
      } as RequestInit);
      let payload: ApiResponse<unknown>;
      try {
        payload = (await response.json()) as ApiResponse<unknown>;
      } catch {
        throw new Error('Telegram sendPhoto returned a non-JSON response');
      }
      if (!response.ok || !payload.ok) {
        throw new TelegramApiError(
          'sendPhoto',
          payload.description || 'Telegram sendPhoto failed',
          {
            errorCode: payload.error_code,
            parameters: payload.parameters,
          }
        );
      }
      if (options?.track) {
        recordOutboundFromSendResult(chatId, payload.result, options.track.kind, options.caption);
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Send 2+ local image buffers as a media group (album).
   * Caption is attached to the first photo only (Telegram API rule).
   */
  async sendMediaGroup(
    chatId: number | string,
    photos: Array<{ buffer: Buffer; filename: string; caption?: string }>
  ) {
    if (photos.length < 2) {
      throw new Error('sendMediaGroup requires at least 2 photos');
    }
    const boundary = `----TextileBotAlbum${Date.now()}${Math.random().toString(16).slice(2)}`;
    const chunks: Buffer[] = [];
    const push = (value: string | Buffer) => {
      chunks.push(typeof value === 'string' ? Buffer.from(value, 'utf8') : value);
    };

    const media = photos.map((photo, index) => ({
      type: 'photo',
      media: `attach://${photo.filename}`,
      ...(index === 0 && photo.caption ? { caption: photo.caption } : {}),
    }));

    push(`--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`);
    push(
      `--${boundary}\r\nContent-Disposition: form-data; name="media"\r\n\r\n${JSON.stringify(media)}\r\n`
    );
    for (const photo of photos) {
      push(
        `--${boundary}\r\nContent-Disposition: form-data; name="${photo.filename}"; filename="${photo.filename}"\r\nContent-Type: image/jpeg\r\n\r\n`
      );
      push(photo.buffer);
      push('\r\n');
    }
    push(`--${boundary}--\r\n`);

    const body = new Uint8Array(Buffer.concat(chunks));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendMediaGroup`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body,
        signal: controller.signal,
        dispatcher: telegramAgent,
      } as RequestInit);
      let payload: ApiResponse<unknown>;
      try {
        payload = (await response.json()) as ApiResponse<unknown>;
      } catch {
        throw new Error('Telegram sendMediaGroup returned a non-JSON response');
      }
      if (!response.ok || !payload.ok) {
        throw new TelegramApiError(
          'sendMediaGroup',
          payload.description || 'Telegram sendMediaGroup failed',
          {
            errorCode: payload.error_code,
            parameters: payload.parameters,
          }
        );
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

  editMessageCaption(
    chatId: number | string,
    messageId: number,
    caption: string,
    options?: {
      reply_markup?: Record<string, unknown>;
    }
  ) {
    return this.call('editMessageCaption', {
      chat_id: chatId,
      message_id: messageId,
      caption,
      ...(options?.reply_markup ? { reply_markup: options.reply_markup } : {}),
    });
  }

  /**
   * Edit a callback source message whether it is text or a photo/caption.
   * Falls back to sendMessage when Telegram rejects the edit.
   */
  async editCallbackMessage(
    chatId: number | string,
    messageId: number,
    text: string,
    options?: {
      reply_markup?: Record<string, unknown>;
      sourceMessage?: {
        text?: string;
        caption?: string;
        photo?: unknown[];
        document?: unknown;
        video?: unknown;
      };
    }
  ) {
    const source = options?.sourceMessage;
    const looksLikeMedia = Boolean(
      source?.photo?.length || source?.document || source?.video || (!source?.text && source?.caption != null)
    );
    const markup = options?.reply_markup;

    try {
      if (looksLikeMedia) {
        return await this.editMessageCaption(chatId, messageId, text, {
          reply_markup: markup,
        });
      }
      return await this.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } catch (firstError: any) {
      const detail = String(firstError?.message || firstError || '');
      const noText = /no text in the message/i.test(detail);
      try {
        if (noText || !looksLikeMedia) {
          return await this.editMessageCaption(chatId, messageId, text, {
            reply_markup: markup,
          });
        }
        return await this.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        return await this.sendMessage(chatId, text, { reply_markup: markup });
      }
    }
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
        {
          signal: controller.signal,
          dispatcher: telegramAgent,
        } as RequestInit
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
