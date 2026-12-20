export type ChannelType = 'web' | 'sms' | 'telegram' | 'whatsapp' | 'email';

export type ViewMode = 'feed' | 'board' | 'calendar';

export interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface AutoTagRule {
  keyword: string;
  tag: string;
}

export interface ParsedReminder {
  remindAt: string; // ISO-8601 timestamp
  matchedText: string;
  message: string;
}

export interface ParsedMessage {
  rawText: string;
  cleanText: string;
  tags: string[];
  checklist: ChecklistItem[];
  reminder: ParsedReminder | null;
}

export interface InboundMessage {
  channel: ChannelType;
  externalSenderId: string; // E.164 phone, Telegram chat_id, or email recipient token
  externalMessageId?: string;
  subject?: string;
  text: string;
  receivedAt: string;
  attachments?: Array<{
    url?: string;
    mimeType: string;
    filename?: string;
  }>;
}

export interface OutboundMessage {
  channel: ChannelType;
  externalRecipientId: string;
  subject?: string;
  text: string;
}

/** Channels a reminder can be pushed back over. */
export type ReminderChannel = Exclude<ChannelType, 'web'>;

export const REMINDER_CHANNELS: readonly ReminderChannel[] = ['email', 'telegram', 'sms', 'whatsapp'];

/** The signed-in user as returned by `GET /api/auth/me`. Never includes secrets. */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  timezone: string;
  preferredReminderChannel: ReminderChannel;
  /** Full secret inbound address, or null when EMAIL_INBOUND_DOMAIN is not configured. */
  inboundEmailAddress: string | null;
  createdAt: string;
}

/** Error body returned by every failing API route. */
export interface ApiError {
  error: string;
  code: string;
  fields?: Record<string, string>;
}
