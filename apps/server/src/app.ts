import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { parseCaptureMessage } from '@mindinbox/shared';
import { allowedOrigin, csrfProtection } from './auth/middleware.js';
import { authRoutes } from './auth/routes.js';
import { noteRoutes } from './notes/routes.js';
import { reminderRoutes } from './reminders/routes.js';
import { ruleRoutes } from './rules/routes.js';
import { tagRoutes } from './tags/routes.js';
import { getChannelStatus } from './config.js';
import { client } from './db/index.js';
import { apiError } from './http/errors.js';

export const app = new Hono();

// Browsers may only make credentialed cross-origin calls from BASE_URL. Native
// apps send no Origin header, so CORS never applies to them; they authenticate
// with `Authorization: Bearer` instead of the cookie.
app.use(
  '/api/*',
  cors({
    origin: (origin) => (origin === allowedOrigin ? origin : null),
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);
app.use('/api/*', csrfProtection);

app.get('/api/health', async (c) => {
  await client.execute('SELECT 1');
  return c.json({
    ok: true,
    service: 'mindinbox',
    channels: getChannelStatus(),
    timestamp: new Date().toISOString(),
  });
});

app.route('/api/auth', authRoutes);

// User-scoped routers each apply `requireAuth` to all of their routes.
app.route('/api/notes', noteRoutes);
app.route('/api/tags', tagRoutes);
app.route('/api/auto-tag-rules', ruleRoutes);
app.route('/api/reminders', reminderRoutes);

const parsePreviewSchema = z.object({
  text: z.string(),
  autoTagRules: z
    .array(
      z.object({
        keyword: z.string(),
        tag: z.string(),
      }),
    )
    .optional(),
});

app.post('/api/parse-preview', async (c) => {
  const body = await c.req.json().catch(() => undefined);
  const parsedBody = parsePreviewSchema.safeParse(body);
  if (!parsedBody.success) {
    return apiError(c, 400, 'invalid_request', 'Invalid request body');
  }

  const result = parseCaptureMessage(parsedBody.data.text, {
    autoTagRules: parsedBody.data.autoTagRules,
  });
  return c.json(result);
});

// Shared-channel webhook endpoints (adapters to be wired in Phases 2 & 3)
app.post('/webhooks/:channel', (c) => {
  const channel = c.req.param('channel');
  if (!['sms', 'telegram', 'whatsapp', 'email'].includes(channel)) {
    return apiError(c, 404, 'unknown_channel', 'Unknown channel');
  }
  return c.json(
    {
      status: 'not_implemented',
      channel,
      message: `Webhook adapter for ${channel} is scaffolded and ready for implementation.`,
    },
    501,
  );
});

app.notFound((c) => apiError(c, 404, 'not_found', 'Not found.'));

app.onError((err, c) => {
  console.error(err);
  return apiError(c, 500, 'internal_error', 'Something went wrong.');
});
