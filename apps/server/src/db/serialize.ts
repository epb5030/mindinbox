import type { Client, Transaction, TransactionMode } from '@libsql/client';

/**
 * Runs database work for a local SQLite file one piece at a time.
 *
 * For `file:` URLs libsql gives every transaction its own SQLite connection.
 * Node runs all requests on one thread, so while one request's transaction is
 * open (it awaits between statements), a write from another request on the
 * main connection fails at once with SQLITE_BUSY. `busy_timeout` cannot help:
 * waiting would block the very thread the open transaction needs to finish.
 *
 * So every client call waits its turn, and a transaction holds the turn until
 * it commits, rolls back or closes. Code inside a transaction must use the
 * transaction object (drizzle's `tx`), never the outer client, or it would
 * wait on itself.
 */
export function serializeClient(client: Client): Client {
  let tail: Promise<void> = Promise.resolve();

  const acquire = (): Promise<() => void> => {
    let release!: () => void;
    const turn = new Promise<void>((resolve) => (release = resolve));
    const ready = tail.then(() => release);
    tail = tail.then(() => turn);
    return ready;
  };

  const queued = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const release = await acquire();
      try {
        return await fn(...args);
      } finally {
        release();
      }
    };

  const transaction = async (mode?: TransactionMode): Promise<Transaction> => {
    const release = await acquire();
    let tx: Transaction;
    try {
      tx = await client.transaction(mode);
    } catch (err) {
      release();
      throw err;
    }
    let released = false;
    const done = () => {
      if (!released) {
        released = true;
        release();
      }
    };
    const end = <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A): R => {
        try {
          const result = fn(...args);
          if (result instanceof Promise) result.then(done, done);
          else done();
          return result;
        } catch (err) {
          done();
          throw err;
        }
      };
    return new Proxy(tx, {
      get(target, prop, receiver) {
        if (prop === 'commit') return end(target.commit.bind(target));
        if (prop === 'rollback') return end(target.rollback.bind(target));
        if (prop === 'close') return end(target.close.bind(target));
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };

  return new Proxy(client, {
    get(target, prop, receiver) {
      switch (prop) {
        case 'execute':
          return queued(target.execute.bind(target) as Client['execute']);
        case 'batch':
          return queued(target.batch.bind(target));
        case 'executeMultiple':
          return queued(target.executeMultiple.bind(target));
        case 'migrate':
          return queued(target.migrate.bind(target));
        case 'transaction':
          return transaction;
        default: {
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        }
      }
    },
  });
}
