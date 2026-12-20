import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { parseCaptureMessage } from '@mindinbox/shared';
import { config, getChannelStatus } from './config.js';
import { client, initDatabase } from './db/index.js';

const app = new Hono();

app.use(
  '/api/*',
  cors({
    origin: config.BASE_URL,
    credentials: true,
  }),
);

app.get('/api/health', async (c) => {
  await client.execute('SELECT 1');
  return c.json({
    ok: true,
    service: 'mindinbox',
    channels: getChannelStatus(),
    timestamp: new Date().toISOString(),
  });
});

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
  const body = await c.req.json();
  const parsedBody = parsePreviewSchema.safeParse(body);
  if (!parsedBody.success) {
    return c.json({ error: 'Invalid request body' }, 400);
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
    return c.json({ error: 'Unknown channel' }, 404);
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

try {
  await initDatabase();
} catch (err) {
  console.error('Database migration failed; refusing to start.', err);
  process.exit(1);
}

serve(
  {
    fetch: app.fetch,
    port: config.PORT,
  },
  (info) => {
    console.log(`MindInbox server listening on http://localhost:${info.port}`);
  },
);
