import { and, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { checklistProgress, extractChecklist, normalizeTagName, setChecklistItemChecked } from '@mindinbox/shared';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { notes, noteTags, reminders, tags } from '../db/schema.js';
import { toFtsQuery } from '../db/search.js';
import { apiError } from '../http/errors.js';
import { parseBody, parseQuery } from '../http/validate.js';
import {
  MAX_NOTE_LENGTH,
  captureNote,
  decodeCursor,
  encodeCursor,
  getNoteRow,
  likeEscape,
  setNoteTags,
  toNoteDtos,
  updateNoteText,
} from './service.js';

const noteText = z
  .string()
  .max(MAX_NOTE_LENGTH, `Notes can be at most ${MAX_NOTE_LENGTH} characters.`)
  .refine((t) => t.trim().length > 0, 'Write something first.');
const tagList = z
  .array(z.string().max(100))
  .max(50)
  .transform((list) => list.map(normalizeTagName).filter(Boolean));
const isoDate = z.string().datetime({ offset: true, message: 'Use an ISO-8601 date-time.' });
const boolParam = z.enum(['true', 'false']).transform((v) => v === 'true');

const listQuery = z.object({
  q: z.string().max(200).optional(),
  tag: z.string().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  archived: z.enum(['true', 'false', 'all']).default('false'),
  pinned: boolParam.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

const createBody = z.object({ text: noteText, tags: tagList.optional() }).strict();
const updateBody = z
  .object({ text: noteText, isPinned: z.boolean(), isArchived: z.boolean() })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update.');
const tagsBody = z.object({ tags: tagList }).strict();
const checklistBody = z.object({ checked: z.boolean() }).strict();

export const noteRoutes = new Hono<AuthEnv>();
noteRoutes.use('*', requireAuth);

noteRoutes.get('/', async (c) => {
  const query = parseQuery(c, listQuery);
  if (!query.ok) return query.response;
  const { q, tag, from, to, archived, pinned, limit, cursor } = query.data;
  const userId = c.var.user.id;

  const where: SQL[] = [eq(notes.userId, userId)];
  if (archived !== 'all') where.push(eq(notes.isArchived, archived === 'true'));
  if (pinned !== undefined) where.push(eq(notes.isPinned, pinned));
  if (from) where.push(gte(notes.createdAt, new Date(from).toISOString()));
  if (to) where.push(lt(notes.createdAt, new Date(to).toISOString()));

  if (tag) {
    // A tag filter includes nested tags: 'work' also matches 'work/projects'.
    const name = normalizeTagName(tag);
    where.push(
      inArray(
        notes.id,
        db
          .select({ id: noteTags.noteId })
          .from(noteTags)
          .innerJoin(tags, eq(tags.id, noteTags.tagId))
          .where(
            and(
              eq(tags.userId, userId),
              or(eq(tags.name, name), sql`${tags.name} LIKE ${`${likeEscape(name)}/%`} ESCAPE '\\'`),
            ),
          ),
      ),
    );
  }

  if (q !== undefined) {
    const match = toFtsQuery(q);
    if (!match) return c.json({ notes: [], nextCursor: null });
    where.push(
      sql`${notes.id} IN (SELECT note_id FROM notes_fts WHERE notes_fts MATCH ${match} AND user_id = ${userId})`,
    );
  }

  if (cursor) {
    const after = decodeCursor(cursor);
    if (!after) return apiError(c, 400, 'invalid_request', 'Invalid cursor.', { cursor: 'Invalid cursor.' });
    where.push(
      or(lt(notes.createdAt, after.createdAt), and(eq(notes.createdAt, after.createdAt), lt(notes.id, after.id)))!,
    );
  }

  const rows = await db
    .select()
    .from(notes)
    .where(and(...where))
    .orderBy(desc(notes.createdAt), desc(notes.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? encodeCursor(page[page.length - 1]!) : null;
  return c.json({ notes: await toNoteDtos(page), nextCursor });
});

noteRoutes.post('/', async (c) => {
  const body = await parseBody(c, createBody);
  if (!body.ok) return body.response;
  const note = await captureNote(c.var.user, { text: body.data.text, tags: body.data.tags, sourceChannel: 'web' });
  return c.json({ note }, 201);
});

noteRoutes.get('/:id', async (c) => {
  const row = await getNoteRow(c.var.user.id, c.req.param('id'));
  if (!row) return apiError(c, 404, 'not_found', 'Note not found.');
  return c.json({ note: (await toNoteDtos([row]))[0] });
});

noteRoutes.patch('/:id', async (c) => {
  const body = await parseBody(c, updateBody);
  if (!body.ok) return body.response;
  const user = c.var.user;
  const note = await db.transaction(async (tx) => {
    const row = await getNoteRow(user.id, c.req.param('id'), tx);
    if (!row) return null;
    if (body.data.text !== undefined && body.data.text !== row.rawText) {
      await updateNoteText(user, row, body.data.text, tx);
    }
    const flags: Partial<typeof notes.$inferInsert> = {};
    if (body.data.isPinned !== undefined) flags.isPinned = body.data.isPinned;
    if (body.data.isArchived !== undefined) flags.isArchived = body.data.isArchived;
    if (Object.keys(flags).length) {
      await tx.update(notes).set({ ...flags, updatedAt: new Date().toISOString() }).where(eq(notes.id, row.id));
    }
    return (await toNoteDtos([(await getNoteRow(user.id, row.id, tx))!], tx))[0]!;
  });
  if (!note) return apiError(c, 404, 'not_found', 'Note not found.');
  return c.json({ note });
});

// Replaces the note's tags. The text is not changed, so a #hashtag still in
// the text comes back if the text is edited later.
noteRoutes.put('/:id/tags', async (c) => {
  const body = await parseBody(c, tagsBody);
  if (!body.ok) return body.response;
  const user = c.var.user;
  const note = await db.transaction(async (tx) => {
    const row = await getNoteRow(user.id, c.req.param('id'), tx);
    if (!row) return null;
    await setNoteTags(tx, user.id, row.id, body.data.tags);
    await tx.update(notes).set({ updatedAt: new Date().toISOString() }).where(eq(notes.id, row.id));
    return (await toNoteDtos([(await getNoteRow(user.id, row.id, tx))!], tx))[0]!;
  });
  if (!note) return apiError(c, 404, 'not_found', 'Note not found.');
  return c.json({ note });
});

// Ticks or unticks a checklist item. The item's line in the text is rewritten
// ("- [x] milk"), so the text, search index and checklist stay consistent.
noteRoutes.patch('/:id/checklist/:itemId', async (c) => {
  const body = await parseBody(c, checklistBody);
  if (!body.ok) return body.response;
  const user = c.var.user;
  const result = await db.transaction(async (tx) => {
    const row = await getNoteRow(user.id, c.req.param('id'), tx);
    if (!row) return 'note_missing' as const;
    const text = setChecklistItemChecked(row.rawText, c.req.param('itemId'), body.data.checked);
    if (text === null) return 'item_missing' as const;
    const checklist = extractChecklist(text);
    await tx
      .update(notes)
      .set({ rawText: text, checklistJson: JSON.stringify(checklist), updatedAt: new Date().toISOString() })
      .where(eq(notes.id, row.id));
    const note = (await toNoteDtos([(await getNoteRow(user.id, row.id, tx))!], tx))[0]!;
    return { note, progress: checklistProgress(checklist) };
  });
  if (result === 'note_missing') return apiError(c, 404, 'not_found', 'Note not found.');
  if (result === 'item_missing') return apiError(c, 404, 'not_found', 'Checklist item not found.');
  return c.json(result);
});

// Deleting a note cancels its pending reminders (they are kept, unlinked, for history).
noteRoutes.delete('/:id', async (c) => {
  const deleted = await db.transaction(async (tx) => {
    const row = await getNoteRow(c.var.user.id, c.req.param('id'), tx);
    if (!row) return false;
    await tx
      .update(reminders)
      .set({ status: 'cancelled' })
      .where(and(eq(reminders.noteId, row.id), eq(reminders.status, 'pending')));
    await tx.delete(notes).where(eq(notes.id, row.id));
    return true;
  });
  if (!deleted) return apiError(c, 404, 'not_found', 'Note not found.');
  return c.json({ ok: true });
});
