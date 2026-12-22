import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Starts the app against a throwaway database. Must be called before anything
 * else imports config (each test file runs in its own process).
 */
export async function createHarness(env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mindinbox-test-'));
  Object.assign(process.env, {
    DATABASE_URL: `file:${path.join(dir, 'test.db')}`,
    BASE_URL: 'http://localhost:5173',
    ...env,
  });
  const { app } = await import('../app.js');
  const { client, initDatabase } = await import('../db/index.js');
  const { SESSION_COOKIE } = await import('../auth/session.js');
  const { registerLimiter } = await import('../auth/routes.js');
  await initDatabase();

  async function call(method: string, url: string, opts: { body?: unknown; token?: string } = {}) {
    const headers: Record<string, string> = { Origin: 'http://localhost:5173' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Cookie = `${SESSION_COOKIE}=${opts.token}`;
    const res = await app.request(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const setCookie = res.headers.get('Set-Cookie') ?? '';
    const cookie = new RegExp(`${SESSION_COOKIE}=([^;]*)`).exec(setCookie)?.[1] ?? null;
    return { status: res.status, body: (await res.json()) as any, cookie };
  }

  let n = 0;
  async function register(extra: Record<string, unknown> = {}) {
    registerLimiter.clear();
    const res = await call('POST', '/api/auth/register', {
      body: { email: `user${++n}@example.test`, password: 'correct horse', ...extra },
    });
    if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
    return { token: res.cookie!, user: res.body.user };
  }

  function close() {
    client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return { app, client, call, register, close };
}
