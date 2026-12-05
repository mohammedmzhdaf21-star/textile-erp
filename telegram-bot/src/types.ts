export type TelegramUser = {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
};

export type TelegramChat = {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
};

export type TelegramMessage = {
  message_id: number;
  chat: TelegramChat;
  text?: string;
  from?: TelegramUser;
};

export type TelegramChatMemberUpdated = {
  chat: TelegramChat;
  new_chat_member: {
    status: string;
    user: TelegramUser;
  };
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  my_chat_member?: TelegramChatMemberUpdated;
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
