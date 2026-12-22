import { serve } from '@hono/node-server';
import { app } from './app.js';
import { pruneExpiredSessions } from './auth/session.js';
import { config } from './config.js';
import { initDatabase } from './db/index.js';

try {
  await initDatabase();
} catch (err) {
  console.error('Database migration failed; refusing to start.', err);
  process.exit(1);
}

await pruneExpiredSessions();
setInterval(() => {
  pruneExpiredSessions().catch((err) => console.error('Session cleanup failed:', err));
}, 60 * 60_000).unref();

serve(
  {
    fetch: app.fetch,
    port: config.PORT,
  },
  (info) => {
    console.log(`MindInbox server listening on http://localhost:${info.port}`);
  },
);
