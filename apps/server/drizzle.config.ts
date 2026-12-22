import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

// Used by `npm run db:generate` (and `db:studio`). The schema in src/db/schema.ts
// is the source of truth; generated SQL migrations live in ./drizzle and are
// committed to the repo. They are applied at server startup by src/db/migrate.ts.
export default defineConfig({
  dialect: 'turso',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'file:./data/mindinbox.db',
    authToken: process.env.DATABASE_AUTH_TOKEN,
  },
  strict: true,
  verbose: true,
});
