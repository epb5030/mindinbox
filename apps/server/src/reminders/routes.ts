import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, lt, ne, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { REMINDER_CHANNELS, type ReminderChannel } from '@mindinbox/shared';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { reminders } from '../db/schema.js';
import { apiError } from '../http/errors.js';
import { parseBody, parseQuery } from '../http/validate.js';
import { getNoteRow, toReminderDto } from '../notes/service.js';

const isoDate = z.string().datetime({ offset: true, message: 'Use an ISO-8601 date-time.' });
const channel = z.enum(REMINDER_CHANNELS as [ReminderChannel, ...ReminderChannel[]]);
const message = z.string().trim().min(1, 'Enter a message.').max(1000);

const listQuery = z.object({
  // upcoming: pending, soonest first. past: everything no longer pending, latest first.
  status: z.enum(['upcoming', 'past', 'all']).default('upcoming'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
const createBody = z
  .object({ message, remindAt: isoDate, targetChannel: channel.optional(), noteId: z.string().max(100).optional() })
  .strict();
const updateBody = z
  .object({ message, remindAt: isoDate, targetChannel: channel })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update.');

export const reminderRoutes = new Hono<AuthEnv>();
reminderRoutes.use('*', requireAuth);

reminderRoutes.get('/', async (c) => {
  const query = parseQuery(c, listQuery);
  if (!query.ok) return query.response;
  const { status, from, to, limit } = query.data;
  const where: SQL[] = [eq(reminders.userId, c.var.user.id)];
  if (status === 'upcoming') where.push(eq(reminders.status, 'pending'));
  if (status === 'past') where.push(ne(reminders.status, 'pending'));
  if (from) where.push(gte(reminders.remindAt, new Date(from).toISOString()));
  if (to) where.push(lt(reminders.remindAt, new Date(to).toISOString()));
  const rows = await db
    .select()
    .from(reminders)
    .where(and(...where))
    .orderBy(status === 'past' ? desc(reminders.remindAt) : asc(reminders.remindAt))
    .limit(limit);
  return c.json({ reminders: rows.map(toReminderDto) });
});

reminderRoutes.post('/', async (c) => {
  const body = await parseBody(c, createBody);
  if (!body.ok) return body.response;
  const user = c.var.user;
  if (body.data.noteId && !(await getNoteRow(user.id, body.data.noteId))) {
    return apiError(c, 400, 'invalid_request', 'Some fields are invalid.', { noteId: 'Note not found.' });
  }
  const [row] = await db
    .insert(reminders)
    .values({
      id: randomUUID(),
      userId: user.id,
      noteId: body.data.noteId ?? null,
      message: body.data.message,
      remindAt: new Date(body.data.remindAt).toISOString(),
      targetChannel: body.data.targetChannel ?? user.preferredReminderChannel,
      createdAt: new Date().toISOString(),
    })
    .returning();
  return c.json({ reminder: toReminderDto(row!) }, 201);
});

// Rescheduling (a new remindAt) puts a sent, failed, done or cancelled reminder back to pending.
reminderRoutes.patch('/:id', async (c) => {
  const body = await parseBody(c, updateBody);
  if (!body.ok) return body.response;
  const { remindAt, ...rest } = body.data;
  const [row] = await db
    .update(reminders)
    .set({
      ...rest,
      ...(remindAt
        ? { remindAt: new Date(remindAt).toISOString(), status: 'pending', sentAt: null, lastError: null }
        : {}),
    })
    .where(and(eq(reminders.id, c.req.param('id')), eq(reminders.userId, c.var.user.id)))
    .returning();
  if (!row) return apiError(c, 404, 'not_found', 'Reminder not found.');
  return c.json({ reminder: toReminderDto(row) });
});

for (const [action, status] of [
  ['done', 'done'],
  ['cancel', 'cancelled'],
] as const) {
  reminderRoutes.post(`/:id/${action}`, async (c) => {
    const [row] = await db
      .update(reminders)
      .set({ status })
      .where(and(eq(reminders.id, c.req.param('id')), eq(reminders.userId, c.var.user.id)))
      .returning();
    if (!row) return apiError(c, 404, 'not_found', 'Reminder not found.');
    return c.json({ reminder: toReminderDto(row) });
  });
}

reminderRoutes.delete('/:id', async (c) => {
  const deleted = await db
    .delete(reminders)
    .where(and(eq(reminders.id, c.req.param('id')), eq(reminders.userId, c.var.user.id)))
    .returning({ id: reminders.id });
  if (deleted.length === 0) return apiError(c, 404, 'not_found', 'Reminder not found.');
  return c.json({ ok: true });
});
