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

/** Palette offered for tag colours; new tags get one picked from their name. */
export const TAG_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#14b8a6', '#0ea5e9', '#64748b'] as const;

/** Stable default colour for a tag name, so the same tag looks the same everywhere. */
export function defaultTagColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return TAG_COLORS[hash % TAG_COLORS.length]!;
}

/** Why an inbound message was not saved. */
export type IngestIgnoredReason =
  | 'unsupported_channel' // e.g. 'web', which has its own API
  | 'unknown_sender' // no account has linked this phone number, chat or email token
  | 'unverified_sender' // linked, but the link was never confirmed
  | 'empty'; // nothing to save (no text)

/** What `ingestMessage` did with one inbound message. */
export type IngestResult =
  | {
      status: 'saved';
      userId: string;
      note: NoteDto;
      /** Short confirmation to send back, e.g. "Saved (#work) · Reminder set for tomorrow 8:00 AM". */
      ack: string;
    }
  | {
      status: 'duplicate';
      userId: string;
      /** The note saved the first time this message arrived. */
      noteId: string;
      ack: string;
    }
  | { status: 'ignored'; reason: IngestIgnoredReason };
