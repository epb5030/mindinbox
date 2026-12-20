// `npm run db:seed`: (re)creates a demo account with sample notes for local development.
// Safe to run repeatedly: it deletes the demo user (cascading to all of its data) and
// recreates it, leaving any other accounts untouched.
import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { parseCaptureMessage } from '@mindinbox/shared';
import { hashPassword } from '../auth/password.js';
import { client, db, initDatabase } from './index.js';
import { autoTagRules, notes, noteTags, reminders, tags, userChannels, users } from './schema.js';

export const DEMO_EMAIL = 'demo@mindinbox.local';
export const DEMO_PASSWORD = 'mindinbox-demo';

const DEMO_RULES = [
  { keyword: 'dentist', tag: 'health' },
  { keyword: 'groceries', tag: 'errands' },
];

// [hours ago, text, source channel]
const DEMO_NOTES: Array<[number, string, string]> = [
  [1, 'Remind me tomorrow at 8am to call the dentist', 'sms'],
  [3, 'Weekend groceries #home\n- eggs\n- oat milk\n- [x] coffee beans\n- spinach', 'telegram'],
  [6, 'Idea: weekly digest email of untagged notes #mindinbox/ideas', 'web'],
  [24, 'Read later: https://www.sqlite.org/fts5.html #reading', 'email'],
  [30, 'Q1 planning #work/projects\n- draft roadmap\n- [x] book room\n- send invites', 'web'],
  [50, 'Remind me next Friday at 5pm to submit the expense report #work', 'whatsapp'],
  [72, 'Gift ideas for Sam: hiking poles, a good thermos #personal', 'web'],
];

const TAG_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7'];

export async function seed(now = new Date()): Promise<void> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  await db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.email, DEMO_EMAIL));

    const userId = randomUUID();
    const createdAt = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    await tx.insert(users).values({
      id: userId,
      email: DEMO_EMAIL,
      displayName: 'Demo User',
      passwordHash,
      timezone: 'UTC',
      inboundEmailToken: randomBytes(12).toString('hex'),
      preferredReminderChannel: 'email',
      createdAt,
    });

    await tx.insert(userChannels).values({
      id: randomUUID(),
      userId,
      channel: 'email',
      externalSenderId: DEMO_EMAIL,
      verifiedAt: createdAt,
      createdAt,
    });

    await tx.insert(autoTagRules).values(
      DEMO_RULES.map((r) => ({ id: randomUUID(), userId, keyword: r.keyword, tagName: r.tag, createdAt })),
    );

    const tagIds = new Map<string, string>();
    for (const [hoursAgo, text, channel] of DEMO_NOTES) {
      const at = new Date(now.getTime() - hoursAgo * 3_600_000);
      const parsed = parseCaptureMessage(text, { referenceDate: at, autoTagRules: DEMO_RULES });
      const noteId = randomUUID();

      await tx.insert(notes).values({
        id: noteId,
        userId,
        sourceChannel: channel,
        rawText: text,
        checklistJson: JSON.stringify(parsed.checklist),
        createdAt: at.toISOString(),
        updatedAt: at.toISOString(),
      });

      for (const name of parsed.tags) {
        let tagId = tagIds.get(name);
        if (!tagId) {
          tagId = randomUUID();
          tagIds.set(name, tagId);
          await tx.insert(tags).values({
            id: tagId,
            userId,
            name,
            color: TAG_COLORS[tagIds.size % TAG_COLORS.length],
            sortOrder: tagIds.size,
          });
        }
        await tx.insert(noteTags).values({ noteId, tagId });
      }

      if (parsed.reminder) {
        await tx.insert(reminders).values({
          id: randomUUID(),
          userId,
          noteId,
          message: parsed.reminder.message,
          remindAt: parsed.reminder.remindAt,
          targetChannel: 'email',
          createdAt: at.toISOString(),
        });
      }
    }
  });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain) {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    console.error('Refusing to seed with NODE_ENV=production (pass --force to override).');
    process.exit(1);
  }
  try {
    await initDatabase();
    await seed();
    console.log(`Seeded demo account: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } catch (err) {
    console.error('Seeding failed:', err);
    process.exitCode = 1;
  } finally {
    client.close();
  }
}
