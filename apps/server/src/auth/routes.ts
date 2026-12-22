import { randomBytes, randomUUID } from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { REMINDER_CHANNELS, type PublicUser, type ReminderChannel } from '@mindinbox/shared';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { apiError, validationError } from '../http/errors.js';
import { RateLimiter, clientIp } from '../http/rate-limit.js';
import {
  clearSessionCookie,
  getCurrentUser,
  readCredential,
  requireAuth,
  setSessionCookie,
  type AuthEnv,
} from './middleware.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  createSession,
  deleteOtherSessions,
  deleteSession,
  hashToken,
  type UserRow,
} from './session.js';

// 10 failed attempts per email+IP, and 50 per IP, every 15 minutes.
export const loginLimiter = new RateLimiter(10, 15 * 60_000);
export const ipLimiter = new RateLimiter(50, 15 * 60_000);
// 5 sign-ups per IP per hour.
export const registerLimiter = new RateLimiter(5, 60 * 60_000);

// Verified against when the email is unknown, so response time doesn't reveal which emails exist.
const dummyHash = hashPassword(randomBytes(16).toString('hex'));

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(254));
const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(256, 'Use at most 256 characters.');
const displayName = z.string().trim().min(1, 'Enter a name.').max(80);
const timezone = z.string().refine(isValidTimezone, 'Unknown time zone.');
const reminderChannel = z.enum(REMINDER_CHANNELS as [ReminderChannel, ...ReminderChannel[]]);

const registerSchema = z.object({
  email,
  password,
  displayName: displayName.optional(),
  timezone: timezone.optional(),
});
const loginSchema = z.object({ email, password: z.string().min(1).max(256) });
const updateMeSchema = z
  .strictObject({ displayName, timezone, preferredReminderChannel: reminderChannel })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update.');
const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(256), newPassword: password });

export function newInboundEmailToken(): string {
  return randomBytes(16).toString('hex');
}

export function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    timezone: user.timezone,
    preferredReminderChannel: user.preferredReminderChannel as ReminderChannel,
    inboundEmailAddress: config.EMAIL_INBOUND_DOMAIN
      ? `${user.inboundEmailToken}@${config.EMAIL_INBOUND_DOMAIN}`
      : null,
    createdAt: user.createdAt,
  };
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

function tooMany(c: Context, retryAfter: number) {
  c.header('Retry-After', String(retryAfter));
  return apiError(c, 429, 'rate_limited', 'Too many attempts. Try again later.');
}

async function startSession(c: Context, user: UserRow) {
  const { token, expiresAt } = await createSession(user.id);
  setSessionCookie(c, token, expiresAt);
  return { token, expiresAt };
}

export const authRoutes = new Hono<AuthEnv>();

authRoutes.post('/register', async (c) => {
  const wait = registerLimiter.hit(clientIp(c));
  if (wait) return tooMany(c, wait);

  const parsed = registerSchema.safeParse(await readJson(c));
  if (!parsed.success) return validationError(c, parsed.error);
  const body = parsed.data;

  if (!config.ALLOW_REGISTRATION) {
    const [row] = await db.select({ n: count() }).from(users);
    if ((row?.n ?? 0) > 0) {
      return apiError(c, 403, 'registration_closed', 'Registration is closed on this server.');
    }
  }

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
  if (existing) {
    return apiError(c, 409, 'email_taken', 'An account with this email already exists.', {
      email: 'An account with this email already exists.',
    });
  }

  const user: UserRow = {
    id: randomUUID(),
    email: body.email,
    displayName: body.displayName ?? body.email.split('@')[0]!,
    passwordHash: await hashPassword(body.password),
    timezone: body.timezone ?? 'UTC',
    inboundEmailToken: newInboundEmailToken(),
    preferredReminderChannel: 'email',
    createdAt: new Date().toISOString(),
  };
  try {
    await db.insert(users).values(user);
  } catch (err) {
    // Lost a race with a concurrent sign-up for the same email.
    if (String(err).includes('UNIQUE')) {
      return apiError(c, 409, 'email_taken', 'An account with this email already exists.');
    }
    throw err;
  }

  await startSession(c, user);
  return c.json({ user: toPublicUser(user) }, 201);
});

authRoutes.post('/login', async (c) => {
  const parsed = loginSchema.safeParse(await readJson(c));
  if (!parsed.success) return validationError(c, parsed.error);
  const { email: loginEmail, password: loginPassword } = parsed.data;

  const ip = clientIp(c);
  const key = `${ip}|${loginEmail}`;
  const wait = Math.max(loginLimiter.hit(key), ipLimiter.hit(ip));
  if (wait) return tooMany(c, wait);

  const [user] = await db.select().from(users).where(eq(users.email, loginEmail)).limit(1);
  const ok = user
    ? await verifyPassword(loginPassword, user.passwordHash)
    : (await verifyPassword(loginPassword, await dummyHash), false);
  if (!user || !ok) {
    return apiError(c, 401, 'invalid_credentials', 'Incorrect email or password.');
  }

  loginLimiter.reset(key);
  await startSession(c, user);
  return c.json({ user: toPublicUser(user) });
});

authRoutes.post('/logout', async (c) => {
  const credential = readCredential(c);
  if (credential) await deleteSession(hashToken(credential.token));
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const auth = await getCurrentUser(c);
  if (!auth) {
    if (readCredential(c)?.source === 'cookie') clearSessionCookie(c);
    return apiError(c, 401, 'unauthenticated', 'Sign in to continue.');
  }
  return c.json({ user: toPublicUser(auth.user) });
});

authRoutes.patch('/me', requireAuth, async (c) => {
  const parsed = updateMeSchema.safeParse(await readJson(c));
  if (!parsed.success) return validationError(c, parsed.error);
  const [updated] = await db.update(users).set(parsed.data).where(eq(users.id, c.var.user.id)).returning();
  return c.json({ user: toPublicUser(updated!) });
});

authRoutes.post('/password', requireAuth, async (c) => {
  const parsed = changePasswordSchema.safeParse(await readJson(c));
  if (!parsed.success) return validationError(c, parsed.error);
  const wait = loginLimiter.hit(`${clientIp(c)}|pw|${c.var.user.id}`);
  if (wait) return tooMany(c, wait);

  if (!(await verifyPassword(parsed.data.currentPassword, c.var.user.passwordHash))) {
    return apiError(c, 400, 'invalid_credentials', 'Current password is incorrect.', {
      currentPassword: 'Current password is incorrect.',
    });
  }
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(parsed.data.newPassword) })
    .where(eq(users.id, c.var.user.id));
  // Changing the password signs out every other browser and device.
  await deleteOtherSessions(c.var.user.id, c.var.session.id);
  return c.json({ ok: true });
});

authRoutes.post('/sessions/revoke-others', requireAuth, async (c) => {
  await deleteOtherSessions(c.var.user.id, c.var.session.id);
  return c.json({ ok: true });
});

authRoutes.post('/inbound-email-token/rotate', requireAuth, async (c) => {
  const [updated] = await db
    .update(users)
    .set({ inboundEmailToken: newInboundEmailToken() })
    .where(eq(users.id, c.var.user.id))
    .returning();
  return c.json({ user: toPublicUser(updated!) });
});
