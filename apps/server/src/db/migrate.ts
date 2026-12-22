import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client } from '@libsql/client';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';

// Resolves to apps/server/drizzle from both src/db (tsx) and dist/db (built).
export const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

/**
 * Connection-level settings. SQLite turns foreign keys off by default, which
 * would silently disable every ON DELETE CASCADE in the schema.
 */
export async function configureConnection(client: Client, url: string): Promise<void> {
  await client.execute('PRAGMA foreign_keys = ON');
  if (url.startsWith('file:') && !url.includes(':memory:')) {
    await client.execute('PRAGMA journal_mode = WAL');
    await client.execute('PRAGMA busy_timeout = 5000');
  }
}

/**
 * Applies any pending migrations from ./drizzle. All pending migrations run in
 * a single batch transaction, so a failure leaves the database unchanged.
 * Already-applied migrations are tracked in `__drizzle_migrations` and skipped.
 */
export async function runMigrations(db: LibSQLDatabase<any>): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
