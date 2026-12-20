import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeTagName, tagAncestors, type TagDto } from '@mindinbox/shared';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { notes, noteTags, tags } from '../db/schema.js';
import { apiError } from '../http/errors.js';
import { parseBody } from '../http/validate.js';
import { ensureTags } from '../notes/service.js';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #6366f1.');
const createBody = z.object({ name: z.string().max(100), color: color.optional() }).strict();
const updateBody = z
  .object({ color, sortOrder: z.number().int().min(-1_000_000).max(1_000_000), isHidden: z.boolean() })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update.');

type TagRow = typeof tags.$inferSelect;

function parentOf(name: string): string | null {
  const i = name.lastIndexOf('/');
  return i === -1 ? null : name.slice(0, i);
}

/** Builds tag DTOs with direct and nested (subtree) counts of non-archived notes. */
async function listTagDtos(userId: string): Promise<TagDto[]> {
  const tagRows = await db
    .select()
    .from(tags)
    .where(eq(tags.userId, userId))
    .orderBy(asc(tags.sortOrder), asc(tags.name));
  const links = await db
    .select({ noteId: noteTags.noteId, name: tags.name })
    .from(noteTags)
    .innerJoin(tags, eq(tags.id, noteTags.tagId))
    .innerJoin(notes, eq(notes.id, noteTags.noteId))
    .where(and(eq(tags.userId, userId), eq(notes.isArchived, false)));

  const direct = new Map<string, Set<string>>();
  const subtree = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, v: string) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = new Set()));
    s.add(v);
  };
  for (const { noteId, name } of links) {
    add(direct, name, noteId);
    add(subtree, name, noteId);
    for (const a of tagAncestors(name)) add(subtree, a, noteId);
  }
  return tagRows.map((t: TagRow) => ({
    id: t.id,
    name: t.name,
    parent: parentOf(t.name),
    color: t.color,
    sortOrder: t.sortOrder,
    isHidden: t.isHidden,
    noteCount: direct.get(t.name)?.size ?? 0,
    totalCount: subtree.get(t.name)?.size ?? 0,
  }));
}

export const tagRoutes = new Hono<AuthEnv>();
tagRoutes.use('*', requireAuth);

tagRoutes.get('/', async (c) => c.json({ tags: await listTagDtos(c.var.user.id) }));

// Creates a tag (and its parents) without attaching it to any note, e.g. for a new Board column.
tagRoutes.post('/', async (c) => {
  const body = await parseBody(c, createBody);
  if (!body.ok) return body.response;
  const name = normalizeTagName(body.data.name);
  if (!name || /\s/.test(name)) {
    return apiError(c, 400, 'invalid_request', 'Some fields are invalid.', { name: 'Use a name without spaces.' });
  }
  const ids = await ensureTags(db, c.var.user.id, [name]);
  if (body.data.color) await db.update(tags).set({ color: body.data.color }).where(eq(tags.id, ids.get(name)!));
  const tag = (await listTagDtos(c.var.user.id)).find((t) => t.name === name);
  return c.json({ tag }, 201);
});

tagRoutes.patch('/:id', async (c) => {
  const body = await parseBody(c, updateBody);
  if (!body.ok) return body.response;
  const updated = await db
    .update(tags)
    .set(body.data)
    .where(and(eq(tags.id, c.req.param('id')), eq(tags.userId, c.var.user.id)))
    .returning({ name: tags.name });
  if (updated.length === 0) return apiError(c, 404, 'not_found', 'Tag not found.');
  const tag = (await listTagDtos(c.var.user.id)).find((t) => t.name === updated[0]!.name);
  return c.json({ tag });
});

// Removes the tag from every note. Notes keep their text, so a #hashtag in a
// note's text brings the tag back if that note is edited.
tagRoutes.delete('/:id', async (c) => {
  const deleted = await db
    .delete(tags)
    .where(and(eq(tags.id, c.req.param('id')), eq(tags.userId, c.var.user.id)))
    .returning({ id: tags.id });
  if (deleted.length === 0) return apiError(c, 404, 'not_found', 'Tag not found.');
  return c.json({ ok: true });
});
