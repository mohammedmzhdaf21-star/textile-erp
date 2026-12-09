export type TelegramUser = {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
};

export type TelegramChat = {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
};

export type TelegramPhotoSize = {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
};

export type TelegramMessage = {
  message_id: number;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
  document?: { file_id: string; file_name?: string; mime_type?: string };
  video?: { file_id: string };
  animation?: { file_id: string };
  sticker?: { file_id: string };
  from?: TelegramUser;
  /** Present on forwarded copies (legacy). */
  forward_from?: TelegramUser;
  /** Bot API 7+ forward origin. */
  forward_origin?: {
    type?: string;
    sender_user?: TelegramUser;
  };
  /** Present when a group is upgraded to a supergroup (old chat id → new). */
  migrate_to_chat_id?: number;
  migrate_from_chat_id?: number;
};

export type TelegramChatMemberUpdated = {
  chat: TelegramChat;
  new_chat_member: {
    status: string;
    user: TelegramUser;
  };
};

export type TelegramCallbackQuery = {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  my_chat_member?: TelegramChatMemberUpdated;
  callback_query?: TelegramCallbackQuery;
};

export type LinkedGroup = {
  chatId: string;
  title: string;
  type: string;
  linkedAt: string;
};

export type BotProfile = {
  id: number;
  username: string;
  firstName: string;
};
