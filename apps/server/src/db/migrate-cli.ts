// `npm run db:migrate`: apply pending migrations without starting the server.
import { client, initDatabase } from './index.js';

try {
  await initDatabase();
  console.log('Database migrations are up to date.');
} catch (err) {
  console.error('Migration failed:', err);
  process.exitCode = 1;
} finally {
  client.close();
}
