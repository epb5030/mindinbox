import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { configureConnection, runMigrations } from './migrate.js';
import * as schema from './schema.js';
import { searchNotes, toFtsQuery } from './search.js';

const now = new Date().toISOString();

describe('database migrations', () => {
  let dir: string;
  let url: string;
  let client: Client;
  let db: LibSQLDatabase<typeof schema>;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mindinbox-test-'));
    url = `file:${path.join(dir, 'test.db')}`;
    client = createClient({ url });
    db = drizzle(client, { schema });
    await configureConnection(client, url);
    await runMigrations(db);
  });

  after(() => {
    client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('creates every table, including the FTS index', async () => {
    const { rows } = await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = rows.map((r) => r.name);
    for (const t of ['users', 'sessions', 'user_channels', 'notes', 'tags', 'note_tags', 'auto_tag_rules', 'reminders', 'notes_fts']) {
      assert.ok(names.includes(t), `missing table ${t}`);
    }
  });

  it('is safe to run again', async () => {
    await runMigrations(db);
    const { rows } = await client.execute('SELECT count(*) AS n FROM __drizzle_migrations');
    const journal = JSON.parse(fs.readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
    assert.equal(Number(rows[0]!.n), journal.entries.length);
  });

  it('keeps the FTS index in sync and scopes search to the user', async () => {
    await db.insert(schema.users).values([
      { id: 'u1', email: 'a@x.test', displayName: 'A', passwordHash: 'x', inboundEmailToken: 't1', createdAt: now },
      { id: 'u2', email: 'b@x.test', displayName: 'B', passwordHash: 'x', inboundEmailToken: 't2', createdAt: now },
    ]);
    await db.insert(schema.notes).values([
      { id: 'n1', userId: 'u1', rawText: 'Call the dentist about cleaning', createdAt: now, updatedAt: now },
      { id: 'n2', userId: 'u2', rawText: 'My own dentist note', createdAt: now, updatedAt: now },
    ]);

    assert.deepEqual((await searchNotes(db, 'u1', 'dent')).map((h) => h.noteId), ['n1']);

    await client.execute("UPDATE notes SET raw_text = 'Buy groceries' WHERE id = 'n1'");
    assert.deepEqual(await searchNotes(db, 'u1', 'dentist'), []);
    assert.deepEqual((await searchNotes(db, 'u1', 'groceries')).map((h) => h.noteId), ['n1']);

    await client.execute("DELETE FROM notes WHERE id = 'n1'");
    assert.deepEqual(await searchNotes(db, 'u1', 'groceries'), []);
  });

  it('enforces foreign keys so deleting a user cascades', async () => {
    await client.execute("DELETE FROM users WHERE id = 'u2'");
    const { rows } = await client.execute("SELECT count(*) AS n FROM notes WHERE user_id = 'u2'");
    assert.equal(Number(rows[0]!.n), 0);
    const fts = await client.execute("SELECT count(*) AS n FROM notes_fts WHERE user_id = 'u2'");
    assert.equal(Number(fts.rows[0]!.n), 0);
  });
});

describe('toFtsQuery', () => {
  it('quotes terms and prefix-matches the last one', () => {
    assert.equal(toFtsQuery('call dent'), '"call" "dent"*');
  });
  it('neutralises FTS syntax in user input', () => {
    assert.equal(toFtsQuery('"oops OR ('), '"oops" "OR"*');
  });
  it('strips leading # from tags', () => {
    assert.equal(toFtsQuery('#work'), '"work"*');
  });
  it('returns null for empty input', () => {
    assert.equal(toFtsQuery('   '), null);
    assert.equal(toFtsQuery('#'), null);
  });
});
