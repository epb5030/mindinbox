import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  checklistProgress,
  defaultTagColor,
  extractChecklist,
  extractTags,
  normalizeTagName,
  parseCaptureMessage,
  tagAncestors,
  type ChannelType,
  type ChecklistItem,
  type NoteDto,
  type ReminderChannel,
  type ReminderDto,
  type ReminderStatus,
} from '@mindinbox/shared';
import type { UserRow } from '../auth/session.js';
import { db } from '../db/index.js';
import { autoTagRules, notes, noteTags, reminders, tags } from '../db/schema.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

export type NoteRow = typeof notes.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;

export const MAX_NOTE_LENGTH = 20_000;

export function toReminderDto(r: ReminderRow): ReminderDto {
  return {
    id: r.id,
    noteId: r.noteId,
    message: r.message,
    remindAt: r.remindAt,
    targetChannel: r.targetChannel as ReminderChannel,
    status: r.status as ReminderStatus,
    sentAt: r.sentAt,
    lastError: r.lastError,
    createdAt: r.createdAt,
  };
}

export async function getAutoTagRules(userId: string, exec: Executor = db) {
  const rows = await exec
    .select({ keyword: autoTagRules.keyword, tag: autoTagRules.tagName })
    .from(autoTagRules)
    .where(eq(autoTagRules.userId, userId));
  return rows;
}

/**
 * Makes sure tag rows exist for every name and its ancestors ('work/projects'
 * also creates 'work', so the hierarchy is complete). Returns name -> id.
 */
export async function ensureTags(exec: Executor, userId: string, names: string[]): Promise<Map<string, string>> {
  const wanted = new Set<string>();
  for (const raw of names) {
    const name = normalizeTagName(raw);
    if (!name) continue;
    wanted.add(name);
    for (const a of tagAncestors(name)) wanted.add(a);
  }
  if (wanted.size === 0) return new Map();
  const list = [...wanted];
  await exec
    .insert(tags)
    .values(list.map((name) => ({ id: randomUUID(), userId, name, color: defaultTagColor(name) })))
    .onConflictDoNothing({ target: [tags.userId, tags.name] });
  const rows = await exec
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(and(eq(tags.userId, userId), inArray(tags.name, list)));
  return new Map(rows.map((r) => [r.name, r.id]));
}

/** Replaces a note's tags with exactly `names` (ancestors are created but not attached). */
export async function setNoteTags(exec: Executor, userId: string, noteId: string, names: string[]): Promise<void> {
  const normalized = [...new Set(names.map(normalizeTagName).filter(Boolean))];
  const ids = await ensureTags(exec, userId, normalized);
  await exec.delete(noteTags).where(eq(noteTags.noteId, noteId));
  if (normalized.length) {
    await exec.insert(noteTags).values(normalized.map((n) => ({ noteId, tagId: ids.get(n)! })));
  }
}

export async function getNoteTagNames(exec: Executor, noteId: string): Promise<string[]> {
  const rows = await exec
    .select({ name: tags.name })
    .from(noteTags)
    .innerJoin(tags, eq(tags.id, noteTags.tagId))
    .where(eq(noteTags.noteId, noteId));
  return rows.map((r) => r.name);
}

/** Loads full DTOs (tags, reminders, checklist) for a set of note rows, keeping their order. */
export async function toNoteDtos(rows: NoteRow[], exec: Executor = db): Promise<NoteDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const tagRows = await exec
    .select({ noteId: noteTags.noteId, name: tags.name })
    .from(noteTags)
    .innerJoin(tags, eq(tags.id, noteTags.tagId))
    .where(inArray(noteTags.noteId, ids))
    .orderBy(asc(tags.name));
  const reminderRows = await exec
    .select()
    .from(reminders)
    .where(inArray(reminders.noteId, ids))
    .orderBy(asc(reminders.remindAt));

  const tagsByNote = new Map<string, string[]>();
  for (const t of tagRows) tagsByNote.set(t.noteId, [...(tagsByNote.get(t.noteId) ?? []), t.name]);
  const remindersByNote = new Map<string, ReminderDto[]>();
  for (const r of reminderRows) {
    if (r.noteId) remindersByNote.set(r.noteId, [...(remindersByNote.get(r.noteId) ?? []), toReminderDto(r)]);
  }

  return rows.map((n) => {
    const checklist = JSON.parse(n.checklistJson) as ChecklistItem[];
    return {
      id: n.id,
      text: n.rawText,
      sourceChannel: n.sourceChannel as ChannelType,
      checklist,
      checklistProgress: checklistProgress(checklist),
      tags: tagsByNote.get(n.id) ?? [],
      reminders: remindersByNote.get(n.id) ?? [],
      isPinned: n.isPinned,
      isArchived: n.isArchived,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    };
  });
}

export async function getNoteRow(userId: string, noteId: string, exec: Executor = db): Promise<NoteRow | undefined> {
  const [row] = await exec
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, userId)))
    .limit(1);
  return row;
}

export interface CaptureInput {
  text: string;
  sourceChannel?: ChannelType;
  externalMessageId?: string;
  /** Extra tags on top of the #hashtags and auto-tag rules found in the text. */
  tags?: string[];
  now?: Date;
}

/**
 * Captures a note the same way for every channel: parses tags (including
 * auto-tag rules), checklist items and a "remind me ..." reminder in the
 * user's time zone, and stores everything in one transaction.
 */
export async function captureNote(user: UserRow, input: CaptureInput): Promise<NoteDto> {
  const now = input.now ?? new Date();
  const rules = await getAutoTagRules(user.id);
  const parsed = parseCaptureMessage(input.text, { referenceDate: now, autoTagRules: rules, timezone: user.timezone });
  const id = randomUUID();
  const stamp = now.toISOString();

  return db.transaction(async (tx) => {
    await tx.insert(notes).values({
      id,
      userId: user.id,
      sourceChannel: input.sourceChannel ?? 'web',
      externalMessageId: input.externalMessageId,
      rawText: input.text,
      checklistJson: JSON.stringify(parsed.checklist),
      createdAt: stamp,
      updatedAt: stamp,
    });
    await setNoteTags(tx, user.id, id, [...parsed.tags, ...(input.tags ?? [])]);
    if (parsed.reminder) {
      await tx.insert(reminders).values({
        id: randomUUID(),
        userId: user.id,
        noteId: id,
        message: parsed.reminder.message,
        remindAt: parsed.reminder.remindAt,
        targetChannel: user.preferredReminderChannel,
        createdAt: stamp,
      });
    }
    const row = (await getNoteRow(user.id, id, tx))!;
    return (await toNoteDtos([row], tx))[0]!;
  });
}

/**
 * Replaces a note's text. Tags that came from the old text are re-derived
 * from the new text; tags that were added by hand (not in the old text) are
 * kept. Reminders are left alone; manage them through the reminders API.
 */
export async function updateNoteText(user: UserRow, note: NoteRow, text: string, exec: Executor): Promise<void> {
  const rules = await getAutoTagRules(user.id, exec);
  const oldDerived = new Set(extractTags(note.rawText, rules));
  const current = await getNoteTagNames(exec, note.id);
  const manual = current.filter((t) => !oldDerived.has(t));
  await exec
    .update(notes)
    .set({
      rawText: text,
      checklistJson: JSON.stringify(extractChecklist(text)),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(notes.id, note.id));
  await setNoteTags(exec, user.id, note.id, [...extractTags(text, rules), ...manual]);
}

export function encodeCursor(row: Pick<NoteRow, 'createdAt' | 'id'>): string {
  return Buffer.from(`${row.createdAt}|${row.id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  return createdAt && id ? { createdAt, id } : null;
}

/** Escapes LIKE wildcards so tag names are matched literally. */
export function likeEscape(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

