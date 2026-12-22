import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lt, ne } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { sessions, users } from '../db/schema.js';

export const SESSION_COOKIE = 'mindinbox_session';

const DAY_MS = 86_400_000;

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;

/**
 * Session tokens are random 256-bit values handed to the client. Only their
 * SHA-256 hash is stored (as sessions.id), so a leaked database can't be used
 * to hijack sessions.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionTtlMs(): number {
  return config.SESSION_TTL_DAYS * DAY_MS;
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + sessionTtlMs());
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });
  return { token, expiresAt };
}

/** Looks up a live session by raw token. Expired sessions are deleted and return null. */
export async function resolveSession(token: string): Promise<{ user: UserRow; session: SessionRow } | null> {
  if (!token || token.length > 256) return null;
  const id = hashToken(token);
  const [row] = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;
  if (new Date(row.session.expiresAt).getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  return row;
}

/**
 * Sliding expiry: once less than half the lifetime remains, push the expiry
 * out again. Returns the new expiry if it changed.
 */
export async function maybeExtendSession(session: SessionRow): Promise<Date | null> {
  const remaining = new Date(session.expiresAt).getTime() - Date.now();
  if (remaining > sessionTtlMs() / 2) return null;
  const expiresAt = new Date(Date.now() + sessionTtlMs());
  await db
    .update(sessions)
    .set({ expiresAt: expiresAt.toISOString() })
    .where(eq(sessions.id, session.id));
  return expiresAt;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** Signs a user out everywhere except (optionally) the current session. */
export async function deleteOtherSessions(userId: string, keepSessionId?: string): Promise<void> {
  await db
    .delete(sessions)
    .where(keepSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)) : eq(sessions.userId, userId));
}

export async function pruneExpiredSessions(): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date().toISOString()));
}
