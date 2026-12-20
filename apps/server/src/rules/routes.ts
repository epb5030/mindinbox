import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeTagName, type AutoTagRuleDto } from '@mindinbox/shared';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { autoTagRules } from '../db/schema.js';
import { apiError } from '../http/errors.js';
import { parseBody } from '../http/validate.js';

const keyword = z.string().trim().min(1, 'Enter a keyword.').max(100);
const tag = z
  .string()
  .max(100)
  .transform(normalizeTagName)
  .refine((t) => t.length > 0 && !/\s/.test(t), 'Use a tag name without spaces.');
const createBody = z.object({ keyword, tag }).strict();
const updateBody = z
  .object({ keyword, tag })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update.');

function toDto(r: typeof autoTagRules.$inferSelect): AutoTagRuleDto {
  return { id: r.id, keyword: r.keyword, tag: r.tagName, createdAt: r.createdAt };
}

/** Keyword rules: a note whose text contains `keyword` (any case) gets `tag` when captured. */
export const ruleRoutes = new Hono<AuthEnv>();
ruleRoutes.use('*', requireAuth);

ruleRoutes.get('/', async (c) => {
  const rows = await db
    .select()
    .from(autoTagRules)
    .where(eq(autoTagRules.userId, c.var.user.id))
    .orderBy(asc(autoTagRules.createdAt));
  return c.json({ rules: rows.map(toDto) });
});

ruleRoutes.post('/', async (c) => {
  const body = await parseBody(c, createBody);
  if (!body.ok) return body.response;
  const [row] = await db
    .insert(autoTagRules)
    .values({
      id: randomUUID(),
      userId: c.var.user.id,
      keyword: body.data.keyword,
      tagName: body.data.tag,
      createdAt: new Date().toISOString(),
    })
    .returning();
  return c.json({ rule: toDto(row!) }, 201);
});

ruleRoutes.patch('/:id', async (c) => {
  const body = await parseBody(c, updateBody);
  if (!body.ok) return body.response;
  const { keyword: kw, tag: tagName } = body.data;
  const [row] = await db
    .update(autoTagRules)
    .set({ ...(kw !== undefined ? { keyword: kw } : {}), ...(tagName !== undefined ? { tagName } : {}) })
    .where(and(eq(autoTagRules.id, c.req.param('id')), eq(autoTagRules.userId, c.var.user.id)))
    .returning();
  if (!row) return apiError(c, 404, 'not_found', 'Rule not found.');
  return c.json({ rule: toDto(row) });
});

ruleRoutes.delete('/:id', async (c) => {
  const deleted = await db
    .delete(autoTagRules)
    .where(and(eq(autoTagRules.id, c.req.param('id')), eq(autoTagRules.userId, c.var.user.id)))
    .returning({ id: autoTagRules.id });
  if (deleted.length === 0) return apiError(c, 404, 'not_found', 'Rule not found.');
  return c.json({ ok: true });
});
