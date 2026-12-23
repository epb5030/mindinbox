import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { ChannelType, InboundMessage, IngestResult, NoteDto } from '@mindinbox/shared';
import type { UserRow } from '../auth/session.js';
import { db } from '../db/index.js';
import { notes, userChannels, users } from '../db/schema.js';
import { captureNote, MAX_NOTE_LENGTH } from '../notes/service.js';

/** Messages stamped further in the future than this are treated as "now" (clock skew, bad data). */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;
const MAX_MESSAGE_ID_LENGTH = 200;

/**
 * Puts a sender id in the form it is stored in `user_channels`, so the same
 * person matches however the provider writes it:
 * - sms / whatsapp: E.164 with no spaces or punctuation ("whatsapp:+1 (555) 010-0000" -> "+15550100000");
 *   WhatsApp ids without a "+" ("15550100000", as Meta's Cloud API sends them) get one
 * - telegram: the chat id as given
 * - email: the secret token, i.e. the address's local part without any "+suffix"
 */
export function normalizeSenderId(channel: ChannelType, raw: string): string {
  const value = raw.trim();
  switch (channel) {
    case 'sms':
    case 'whatsapp': {
      const digits = value.replace(/^whatsapp:/i, '').replace(/[\s().-]/g, '');
      if (digits.startsWith('00')) return `+${digits.slice(2)}`;
      // Meta's WhatsApp Cloud API sends international numbers without the "+".
      // (Bare SMS numbers may be national, so they are left alone.)
      if (channel === 'whatsapp' && /^[1-9]\d{6,14}$/.test(digits)) return `+${digits}`;
      return digits;
    }
    case 'email':
      return value.toLowerCase().split('@')[0]!.split('+')[0]!;
    default:
      return value;
  }
}

/**
 * The note text for an inbound message. For email the subject becomes the
 * first line (so "Remind me tomorrow to ..." works as a subject) and the
 * signature after a "-- " line is dropped.
 */
export function inboundText(message: InboundMessage): string {
  let body = message.text.replace(/\r\n?/g, '\n');
  if (message.channel === 'email') {
    const signature = body.search(/^-- ?$/m);
    if (signature >= 0) body = body.slice(0, signature);
    const subject = message.subject?.trim();
    body = body.trim();
    if (subject && !body.startsWith(subject)) body = body ? `${subject}\n\n${body}` : subject;
  }
  return body.trim();
}

/** Provider message ids are opaque; very long ones are hashed so they fit the index. */
function messageKey(id: string | undefined): string | undefined {
  const trimmed = id?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= MAX_MESSAGE_ID_LENGTH) return trimmed;
  return `sha256:${createHash('sha256').update(trimmed).digest('hex')}`;
}

function receivedTime(receivedAt: string, now: Date): Date {
  const t = new Date(receivedAt);
  if (Number.isNaN(t.getTime()) || t.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS) return now;
  return t;
}

type SenderMatch = { user: UserRow } | { ignored: 'unknown_sender' | 'unverified_sender' };

async function findSender(channel: ChannelType, senderId: string): Promise<SenderMatch> {
  if (!senderId) return { ignored: 'unknown_sender' };
  if (channel === 'email') {
    const [user] = await db.select().from(users).where(eq(users.inboundEmailToken, senderId)).limit(1);
    return user ? { user } : { ignored: 'unknown_sender' };
  }
  const [row] = await db
    .select({ user: users, verifiedAt: userChannels.verifiedAt })
    .from(userChannels)
    .innerJoin(users, eq(users.id, userChannels.userId))
    .where(and(eq(userChannels.channel, channel), eq(userChannels.externalSenderId, senderId)))
    .limit(1);
  if (!row) return { ignored: 'unknown_sender' };
  if (!row.verifiedAt) return { ignored: 'unverified_sender' };
  return { user: row.user };
}

async function findExisting(userId: string, channel: ChannelType, key: string): Promise<string | null> {
  const [row] = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.sourceChannel, channel), eq(notes.externalMessageId, key)))
    .limit(1);
  return row?.id ?? null;
}

function isUniqueViolation(err: unknown): boolean {
  for (let e: any = err; e; e = e.cause) {
    if (String(e.message ?? '').includes('UNIQUE constraint failed')) return true;
  }
  return false;
}

const dayKey = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** "today 8:00 AM", "tomorrow 8:00 AM", "Fri 8:00 AM", "Jan 9 8:00 AM" or "Jan 9, 2028 8:00 AM", in the user's zone. */
export function describeWhen(when: Date, now: Date, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(when);
  const days = Math.round(
    (Date.parse(`${dayKey(when, timeZone)}T00:00:00Z`) - Date.parse(`${dayKey(now, timeZone)}T00:00:00Z`)) / 86_400_000,
  );
  if (days === 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  if (days > 1 && days < 7) {
    return `${new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(when)} ${time}`;
  }
  const sameYear = dayKey(when, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(when);
  return `${date} ${time}`;
}

/** The one-line confirmation a channel can send back, e.g. "Saved (#work) · 3 items · Reminder set for tomorrow 8:00 AM". */
export function formatAck(note: NoteDto, user: Pick<UserRow, 'timezone'>, now: Date, trimmed = false): string {
  const parts = [note.tags.length ? `Saved (${note.tags.map((t) => `#${t}`).join(' ')})` : 'Saved'];
  const { total } = note.checklistProgress;
  if (total) parts.push(`${total} ${total === 1 ? 'item' : 'items'}`);
  const reminder = note.reminders.find((r) => r.status === 'pending');
  if (reminder) {
    const when = new Date(reminder.remindAt);
    const described = describeWhen(when, now, user.timezone);
    // A message that arrived late can ask for a time that has already passed;
    // the reminder stays pending, so the scheduler sends it straight away.
    parts.push(when.getTime() <= now.getTime() ? `Reminder was due ${described}, sending it now` : `Reminder set for ${described}`);
  }
  if (trimmed) parts.push(`Trimmed to ${MAX_NOTE_LENGTH.toLocaleString('en-US')} characters`);
  return parts.join(' · ');
}

/**
 * Turns one verified inbound message (from any channel adapter) into a note
 * for the user it belongs to: tags, auto-tag rules, checklist and reminder
 * are parsed in that user's time zone, relative to when the message was sent.
 *
 * - Unknown or unconfirmed senders are ignored and nothing is stored.
 * - A message id seen before for the same user and channel (a webhook retry)
 *   returns the original note instead of saving a copy, even when the retries
 *   arrive at the same time.
 *
 * Adapters should verify the provider's signature before calling this, and
 * answer the provider with success for ignored messages so it stops retrying.
 */
export async function ingestMessage(message: InboundMessage, now = new Date()): Promise<IngestResult> {
  const channel = message.channel;
  if (channel === 'web') return { status: 'ignored', reason: 'unsupported_channel' };

  const match = await findSender(channel, normalizeSenderId(channel, message.externalSenderId));
  if ('ignored' in match) return { status: 'ignored', reason: match.ignored };
  const { user } = match;

  let text = inboundText(message);
  if (!text) return { status: 'ignored', reason: 'empty' };
  const trimmed = text.length > MAX_NOTE_LENGTH;
  if (trimmed) text = text.slice(0, MAX_NOTE_LENGTH);

  const key = messageKey(message.externalMessageId);
  const duplicate = (noteId: string): IngestResult => ({ status: 'duplicate', userId: user.id, noteId, ack: 'Already saved' });
  if (key) {
    const existing = await findExisting(user.id, channel, key);
    if (existing) return duplicate(existing);
  }

  try {
    const note = await captureNote(user, {
      text,
      sourceChannel: channel,
      externalMessageId: key,
      now: receivedTime(message.receivedAt, now),
    });
    return { status: 'saved', userId: user.id, note, ack: formatAck(note, user, now, trimmed) };
  } catch (err) {
    // A retry that raced the first copy past the check above.
    if (key && isUniqueViolation(err)) {
      const existing = await findExisting(user.id, channel, key);
      if (existing) return duplicate(existing);
    }
    throw err;
  }
}
