import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { config } from '../config.js';
import { apiError } from '../http/errors.js';
import {
  SESSION_COOKIE,
  maybeExtendSession,
  resolveSession,
  type SessionRow,
  type UserRow,
} from './session.js';

export type AuthSource = 'cookie' | 'bearer';

export interface AuthVariables {
  user: UserRow;
  session: SessionRow;
  authSource: AuthSource;
}

export type AuthEnv = { Variables: AuthVariables };

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const allowedOrigin = new URL(config.BASE_URL).origin;

function isSecureCookie(): boolean {
  return config.BASE_URL.startsWith('https://');
}

export function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureCookie(),
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isSecureCookie() });
}

/** Reads the raw credential from `Authorization: Bearer` or, failing that, the session cookie. */
export function readCredential(c: Context): { token: string; source: AuthSource } | null {
  const header = c.req.header('Authorization');
  if (header) {
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    return match?.[1] ? { token: match[1], source: 'bearer' } : null;
  }
  const cookie = getCookie(c, SESSION_COOKIE);
  return cookie ? { token: cookie, source: 'cookie' } : null;
}

/**
 * The single place the current user is worked out. Bearer tokens currently
 * resolve against the same sessions table; mobile device tokens (#15) slot in
 * here without changing any route.
 */
export async function getCurrentUser(c: Context): Promise<AuthVariables | null> {
  const credential = readCredential(c);
  if (!credential) return null;
  const resolved = await resolveSession(credential.token);
  if (!resolved) return null;

  if (credential.source === 'cookie') {
    const extended = await maybeExtendSession(resolved.session);
    if (extended) {
      resolved.session.expiresAt = extended.toISOString();
      setSessionCookie(c, credential.token, extended);
    }
  }
  return { ...resolved, authSource: credential.source };
}

/** Rejects with 401 unless the request is authenticated; exposes c.var.user / c.var.session. */
export const requireAuth: MiddlewareHandler<AuthEnv> = createMiddleware<AuthEnv>(async (c, next) => {
  const auth = await getCurrentUser(c);
  if (!auth) {
    if (readCredential(c)?.source === 'cookie') clearSessionCookie(c);
    return apiError(c, 401, 'unauthenticated', 'Sign in to continue.');
  }
  c.set('user', auth.user);
  c.set('session', auth.session);
  c.set('authSource', auth.authSource);
  await next();
});

/**
 * CSRF protection for cookie-authenticated requests. Browsers always send
 * Origin on cross-site state-changing requests, so any unsafe request that
 * carries the session cookie must come from BASE_URL. Requests without the
 * cookie (native apps using bearer tokens, webhooks) are not affected.
 */
export const csrfProtection: MiddlewareHandler = createMiddleware(async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method) && getCookie(c, SESSION_COOKIE) && !c.req.header('Authorization')) {
    const origin = c.req.header('Origin');
    const fetchSite = c.req.header('Sec-Fetch-Site');
    const crossSite = origin ? origin !== allowedOrigin : fetchSite === 'cross-site';
    if (crossSite) {
      return apiError(c, 403, 'csrf_rejected', 'Cross-site request blocked.');
    }
  }
  await next();
});
