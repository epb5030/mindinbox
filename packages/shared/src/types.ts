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

export type ReminderStatus = 'pending' | 'sent' | 'done' | 'failed' | 'cancelled';

export interface ReminderDto {
  id: string;
  noteId: string | null;
  message: string;
  remindAt: string;
  targetChannel: ReminderChannel;
  status: ReminderStatus;
  sentAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface NoteDto {
  id: string;
  text: string;
  sourceChannel: ChannelType;
  checklist: ChecklistItem[];
  checklistProgress: { done: number; total: number };
  tags: string[];
  reminders: ReminderDto[];
  isPinned: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoteListResponse {
  notes: NoteDto[];
  /** Pass as `cursor` to fetch the next page; null when there are no more. */
  nextCursor: string | null;
}

export interface TagDto {
  id: string;
  name: string;
  /** Parent tag name for nested tags ('work' for 'work/projects'), else null. */
  parent: string | null;
  color: string;
  sortOrder: number;
  isHidden: boolean;
  /** Non-archived notes with exactly this tag. */
  noteCount: number;
  /** Non-archived notes with this tag or any tag nested under it. */
  totalCount: number;
}

export interface AutoTagRuleDto {
  id: string;
  keyword: string;
  tag: string;
  createdAt: string;
}
