import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { config } from '../config.js';
import * as schema from './schema.js';

if (config.DATABASE_URL.startsWith('file:')) {
  const filePath = config.DATABASE_URL.slice('file:'.length);
  const dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

export const client = createClient({
  url: config.DATABASE_URL,
});

export const db = drizzle(client, { schema });
