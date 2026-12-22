import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { config } from '../config.js';
import { configureConnection, runMigrations } from './migrate.js';
import { serializeClient } from './serialize.js';
import * as schema from './schema.js';

if (config.DATABASE_URL.startsWith('file:') && !config.DATABASE_URL.includes(':memory:')) {
  const filePath = config.DATABASE_URL.slice('file:'.length);
  const dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

const rawClient = createClient({
  url: config.DATABASE_URL,
  authToken: config.DATABASE_AUTH_TOKEN,
});

// A local SQLite file allows one writer at a time, and libsql opens a separate
// connection per transaction, so requests take turns (see serialize.ts).
// Remote libsql/Turso servers handle concurrency themselves.
export const client = config.DATABASE_URL.startsWith('file:') ? serializeClient(rawClient) : rawClient;

export const db = drizzle(client, { schema });

export type Database = typeof db;

/** Prepares the connection and applies pending migrations. Call once at startup. */
export async function initDatabase(): Promise<void> {
  await configureConnection(client, config.DATABASE_URL);
  await runMigrations(db);
}
