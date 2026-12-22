import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

// Point the app at a throwaway database before anything reads config.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mindinbox-auth-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'auth.db')}`;
process.env.BASE_URL = 'http://localhost:5173';
process.env.EMAIL_INBOUND_DOMAIN = 'in.example.test';

const { app } = await import('../app.js');
const { client, initDatabase } = await import('../db/index.js');
const { config } = await import('../config.js');
const { ipLimiter, loginLimiter, registerLimiter } = await import('./routes.js');
const { SESSION_COOKIE } = await import('./session.js');

const ORIGIN = 'http://localhost:5173';

interface Res {
  status: number;
  body: any;
  cookie: string | null;
  setCookie: string;
}

async function call(
  method: string,
  url: string,
  opts: { body?: unknown; cookie?: string; bearer?: string; origin?: string | null } = {},
): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.cookie) headers.Cookie = `${SESSION_COOKIE}=${opts.cookie}`;
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  const res = await app.request(url, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const setCookie = res.headers.get('Set-Cookie') ?? '';
  const match = new RegExp(`${SESSION_COOKIE}=([^;]*)`).exec(setCookie);
  return { status: res.status, body: await res.json(), cookie: match ? match[1]! : null, setCookie };
}

let n = 0;
async function register(extra: Record<string, unknown> = {}) {
  const email = `user${++n}@example.test`;
  const res = await call('POST', '/api/auth/register', {
    body: { email, password: 'correct horse', ...extra },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { email, token: res.cookie!, user: res.body.user };
}

before(async () => {
  await initDatabase();
});

beforeEach(() => {
  loginLimiter.clear();
  ipLimiter.clear();
  registerLimiter.clear();
  config.ALLOW_REGISTRATION = true;
});

after(() => {
  client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('register', () => {
  it('creates the user, sets an HttpOnly SameSite cookie and returns no secrets', async () => {
    const res = await call('POST', '/api/auth/register', {
      body: { email: '  New@Example.TEST ', password: 'correct horse', timezone: 'America/New_York' },
    });
    assert.equal(res.status, 201);
    assert.match(res.setCookie, /HttpOnly/i);
    assert.match(res.setCookie, /SameSite=Lax/i);
    assert.equal(res.body.user.email, 'new@example.test');
    assert.equal(res.body.user.displayName, 'new');
    assert.equal(res.body.user.timezone, 'America/New_York');
    assert.match(res.body.user.inboundEmailAddress, /^[0-9a-f]{32}@in\.example\.test$/);
    assert.equal(res.body.user.passwordHash, undefined);

    const { rows } = await client.execute("SELECT password_hash FROM users WHERE email = 'new@example.test'");
    assert.match(String(rows[0]!.password_hash), /^scrypt\$/);
  });

  it('stores only a hash of the session token', async () => {
    const { token } = await register();
    const { rows } = await client.execute({ sql: 'SELECT count(*) AS n FROM sessions WHERE id = ?', args: [token] });
    assert.equal(Number(rows[0]!.n), 0);
  });

  it('rejects duplicate emails and invalid input with JSON errors', async () => {
    const { email } = await register();
    const dup = await call('POST', '/api/auth/register', { body: { email, password: 'another one' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'email_taken');

    const bad = await call('POST', '/api/auth/register', {
      body: { email: 'nope', password: 'short', timezone: 'Mars/Base' },
    });
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['email', 'password', 'timezone']);
  });

  it('honours ALLOW_REGISTRATION=false once an account exists', async () => {
    config.ALLOW_REGISTRATION = false;
    const res = await call('POST', '/api/auth/register', { body: { email: 'late@example.test', password: 'correct horse' } });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'registration_closed');
  });
});

describe('login, me and logout', () => {
  it('logs in, resolves the user from the cookie, and logs out', async () => {
    const { email } = await register();
    const login = await call('POST', '/api/auth/login', { body: { email, password: 'correct horse' } });
    assert.equal(login.status, 200);
    assert.ok(login.cookie);

    const me = await call('GET', '/api/auth/me', { cookie: login.cookie! });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);

    const out = await call('POST', '/api/auth/logout', { cookie: login.cookie! });
    assert.equal(out.status, 200);
    assert.equal(out.cookie, '');
    assert.equal((await call('GET', '/api/auth/me', { cookie: login.cookie! })).status, 401);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const { email } = await register();
    const wrong = await call('POST', '/api/auth/login', { body: { email, password: 'wrong password' } });
    const unknown = await call('POST', '/api/auth/login', { body: { email: 'ghost@example.test', password: 'whatever1' } });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
  });

  it('accepts the same token as a Bearer header, without an Origin (native apps)', async () => {
    const { token, email } = await register();
    const me = await call('GET', '/api/auth/me', { bearer: token, origin: null });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);

    const patch = await call('PATCH', '/api/auth/me', { bearer: token, origin: null, body: { displayName: 'Phone' } });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.user.displayName, 'Phone');

    assert.equal((await call('GET', '/api/auth/me', { bearer: 'not-a-real-token', origin: null })).status, 401);
  });

  it('rate-limits repeated failed logins', async () => {
    const { email } = await register();
    let last: Res | undefined;
    for (let i = 0; i < 11; i++) {
      last = await call('POST', '/api/auth/login', { body: { email, password: 'wrong password' } });
    }
    assert.equal(last!.status, 429);
  });

  it('extends a cookie session once less than half its lifetime is left', async () => {
    const { token } = await register();
    const soon = new Date(Date.now() + 86_400_000).toISOString();
    await client.execute({ sql: 'UPDATE sessions SET expires_at = ?', args: [soon] });
    const me = await call('GET', '/api/auth/me', { cookie: token });
    assert.equal(me.status, 200);
    assert.equal(me.cookie, token);
    const { rows } = await client.execute('SELECT max(expires_at) AS e FROM sessions');
    assert.ok(new Date(String(rows[0]!.e)).getTime() > Date.now() + 20 * 86_400_000);
  });

  it('rejects expired sessions', async () => {
    const { token } = await register();
    await client.execute("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await call('GET', '/api/auth/me', { cookie: token })).status, 401);
  });
});

describe('settings', () => {
  it('updates timezone and reminder channel, and validates them', async () => {
    const { token } = await register();
    const ok = await call('PATCH', '/api/auth/me', {
      cookie: token,
      body: { timezone: 'Europe/Berlin', preferredReminderChannel: 'telegram' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.timezone, 'Europe/Berlin');
    assert.equal(ok.body.user.preferredReminderChannel, 'telegram');

    const bad = await call('PATCH', '/api/auth/me', {
      cookie: token,
      body: { preferredReminderChannel: 'carrier-pigeon', email: 'hijack@example.test' },
    });
    assert.equal(bad.status, 400);
  });

  it('rejects an empty settings update with a 400, not a 500', async () => {
    const { token } = await register();
    const res = await call('PATCH', '/api/auth/me', { cookie: token, body: {} });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'invalid_request');
  });

  it('rotates the inbound email token', async () => {
    const { token, user } = await register();
    const res = await call('POST', '/api/auth/inbound-email-token/rotate', { cookie: token });
    assert.equal(res.status, 200);
    assert.notEqual(res.body.user.inboundEmailAddress, user.inboundEmailAddress);
  });

  it('changing the password signs out other sessions but keeps this one', async () => {
    const { token, email } = await register();
    const other = (await call('POST', '/api/auth/login', { body: { email, password: 'correct horse' } })).cookie!;

    const wrong = await call('POST', '/api/auth/password', {
      cookie: token,
      body: { currentPassword: 'nope nope', newPassword: 'brand new pass' },
    });
    assert.equal(wrong.status, 400);

    const res = await call('POST', '/api/auth/password', {
      cookie: token,
      body: { currentPassword: 'correct horse', newPassword: 'brand new pass' },
    });
    assert.equal(res.status, 200);
    assert.equal((await call('GET', '/api/auth/me', { cookie: token })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { cookie: other })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { body: { email, password: 'brand new pass' } })).status, 200);
  });
});

describe('CORS and CSRF', () => {
  it('blocks cookie-authenticated writes from another origin', async () => {
    const { token } = await register();
    const res = await call('PATCH', '/api/auth/me', {
      cookie: token,
      origin: 'https://evil.example',
      body: { displayName: 'pwned' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'csrf_rejected');
  });

  it('only grants CORS to BASE_URL', async () => {
    const good = await app.request('/api/auth/me', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' } });
    assert.equal(good.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    assert.equal(good.headers.get('Access-Control-Allow-Credentials'), 'true');
    const evil = await app.request('/api/auth/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
  });

  it('returns JSON 404s and 401s rather than redirects', async () => {
    const missing = await call('GET', '/api/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'not_found');
    const me = await call('GET', '/api/auth/me');
    assert.equal(me.status, 401);
    assert.equal(me.body.code, 'unauthenticated');
  });
});
