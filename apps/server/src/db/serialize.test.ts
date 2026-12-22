import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { createHarness } from '../test/harness.js';

test('writes from other requests wait for an open transaction instead of failing', async () => {
  await createHarness();
  const { client, db } = await import('./index.js');
  await client.execute('CREATE TABLE IF NOT EXISTS concurrency_probe (x INTEGER)');

  const order: string[] = [];
  const slowTx = db.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO concurrency_probe VALUES (1)`);
    await new Promise((resolve) => setTimeout(resolve, 100)); // other requests run meanwhile
    await tx.run(sql`INSERT INTO concurrency_probe VALUES (2)`);
    order.push('tx');
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const plainWrite = client.execute('INSERT INTO concurrency_probe VALUES (3)').then(() => order.push('write'));
  const otherTx = db.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO concurrency_probe VALUES (4)`);
    order.push('tx2');
  });
  await Promise.all([slowTx, plainWrite, otherTx]);

  assert.deepEqual(order, ['tx', 'write', 'tx2']);
  const rows = await client.execute('SELECT count(*) AS n FROM concurrency_probe');
  assert.equal(Number(rows.rows[0]!.n), 4);
});

test('a rolled-back transaction releases its turn', async () => {
  const { client, db } = await import('./index.js');
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO concurrency_probe VALUES (5)`);
      throw new Error('boom');
    }),
    /boom/,
  );
  const rows = await client.execute('SELECT count(*) AS n FROM concurrency_probe WHERE x = 5');
  assert.equal(Number(rows.rows[0]!.n), 0);
});
