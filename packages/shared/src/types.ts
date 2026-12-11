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
