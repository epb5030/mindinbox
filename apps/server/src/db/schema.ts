import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  timezone: text('timezone').notNull().default('UTC'),
  inboundEmailToken: text('inbound_email_token').notNull().unique(),
  preferredReminderChannel: text('preferred_reminder_channel').notNull().default('email'),
  createdAt: text('created_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)],
);

export const userChannels = sqliteTable(
  'user_channels',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(), // 'sms' | 'telegram' | 'whatsapp' | 'email'
    externalSenderId: text('external_sender_id').notNull(), // E.164 phone, Telegram chat_id, email address
    verifiedAt: text('verified_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('user_channels_channel_sender_idx').on(table.channel, table.externalSenderId),
    index('user_channels_user_idx').on(table.userId),
  ],
);

export const notes = sqliteTable(
  'notes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceChannel: text('source_channel').notNull().default('web'),
    externalMessageId: text('external_message_id'),
    rawText: text('raw_text').notNull(),
    checklistJson: text('checklist_json').notNull().default('[]'),
    isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('notes_user_created_idx').on(table.userId, table.createdAt),
    // Webhook retries carry the same message id; this makes the second copy a no-op.
    // NULL ids (web captures) never conflict.
    uniqueIndex('notes_user_channel_message_idx').on(table.userId, table.sourceChannel, table.externalMessageId),
  ],
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(), // e.g. 'work' or 'work/projects'
    color: text('color').notNull().default('#6366f1'),
    sortOrder: integer('sort_order').notNull().default(0),
    isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [uniqueIndex('tags_user_name_idx').on(table.userId, table.name)],
);

export const noteTags = sqliteTable(
  'note_tags',
  {
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('note_tags_unique_idx').on(table.noteId, table.tagId),
    index('note_tags_tag_idx').on(table.tagId),
  ],
);

export const autoTagRules = sqliteTable(
  'auto_tag_rules',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    keyword: text('keyword').notNull(),
    tagName: text('tag_name').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('auto_tag_rules_user_idx').on(table.userId)],
);

export const reminders = sqliteTable(
  'reminders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    noteId: text('note_id').references(() => notes.id, { onDelete: 'set null' }),
    message: text('message').notNull(),
    remindAt: text('remind_at').notNull(),
    targetChannel: text('target_channel').notNull(), // 'sms' | 'telegram' | 'whatsapp' | 'email'
    status: text('status').notNull().default('pending'), // 'pending' | 'sent' | 'done' | 'failed' | 'cancelled'
    sentAt: text('sent_at'),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('reminders_due_idx').on(table.status, table.remindAt),
    index('reminders_user_idx').on(table.userId),
    index('reminders_note_idx').on(table.noteId),
  ],
);

// Full-text search: `notes_fts` is an FTS5 virtual table created in a custom
// migration (drizzle/0001_notes_fts.sql) and kept in sync with `notes` by
// triggers. drizzle-kit cannot model virtual tables, so it is not declared here;
// query it through src/db/search.ts.
