import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { InboundMessage, ReminderChannel } from '@mindinbox/shared';
import { createHarness } from '../test/harness.js';

const h = await createHarness({ EMAIL_INBOUND_DOMAIN: 'in.example.test' });
after(() => h.close());

const { db } = await import('../db/index.js');
const { userChannels } = await import('../db/schema.js');
const { ingestMessage, normalizeSenderId, inboundText, describeWhen } = await import('./ingest.js');

// Tuesday 2026-12-22, 10:00 in Berlin.
const NOW = new Date('2026-12-22T09:00:00Z');

async function link(userId: string, channel: ReminderChannel, externalSenderId: string, verified = true) {
  await db.insert(userChannels).values({
    id: randomUUID(),
    userId,
    channel,
    externalSenderId,
    verifiedAt: verified ? NOW.toISOString() : null,
    createdAt: NOW.toISOString(),
  });
}

const msg = (m: Partial<InboundMessage> & Pick<InboundMessage, 'channel' | 'externalSenderId' | 'text'>): InboundMessage => ({
  receivedAt: NOW.toISOString(),
  ...m,
});

describe('normalizeSenderId', () => {
  it('reduces phone numbers to E.164 and email addresses to their token', () => {
    assert.equal(normalizeSenderId('whatsapp', 'whatsapp:+1 (555) 010-0000'), '+15550100000');
    assert.equal(normalizeSenderId('sms', '0049 151 2345678'), '+491512345678');
    assert.equal(normalizeSenderId('whatsapp', '15550100000'), '+15550100000'); // Meta Cloud API wa_id
    assert.equal(normalizeSenderId('sms', '5550100000'), '5550100000'); // could be national: left alone
    assert.equal(normalizeSenderId('telegram', ' 123456 '), '123456');
    assert.equal(normalizeSenderId('email', 'AbC123+work@in.example.test'), 'abc123');
  });
});

describe('inboundText', () => {
  it('puts the email subject first and drops the signature', () => {
    const text = inboundText(
      msg({ channel: 'email', externalSenderId: 'x', subject: 'Remind me tomorrow at 9am to renew passport', text: 'Need photos too\r\n-- \r\nSent from my phone' }),
    );
    assert.equal(text, 'Remind me tomorrow at 9am to renew passport\n\nNeed photos too');
  });
});

describe('describeWhen', () => {
  it('uses today / tomorrow / weekday / date in the user time zone', () => {
    const tz = 'Europe/Berlin';
    assert.equal(describeWhen(new Date('2026-12-22T16:00:00Z'), NOW, tz), 'today 5:00 PM');
    assert.equal(describeWhen(new Date('2026-12-23T07:00:00Z'), NOW, tz), 'tomorrow 8:00 AM');
    assert.equal(describeWhen(new Date('2026-12-25T07:00:00Z'), NOW, tz), 'Fri 8:00 AM');
    assert.equal(describeWhen(new Date('2027-01-09T07:00:00Z'), NOW, tz), 'Jan 9, 2027 8:00 AM');
    // 23:30 UTC on the 22nd is already the 23rd in Berlin.
    assert.equal(describeWhen(new Date('2026-12-22T23:30:00Z'), NOW, tz), 'tomorrow 12:30 AM');
  });
});

describe('ingestMessage', () => {
  let alice: { id: string; inboundEmailAddress: string };
  let bob: { id: string };
  before(async () => {
    const a = await h.register({ timezone: 'Europe/Berlin' });
    alice = a.user;
    await h.call('POST', '/api/auto-tag-rules', { token: a.token, body: { keyword: 'dentist', tag: 'health' } });
    bob = (await h.register()).user;
    await link(alice.id, 'telegram', '1001');
    await link(alice.id, 'sms', '+15550100000');
    await link(bob.id, 'whatsapp', '+447700900123', false);
  });

  it('saves a note for a verified sender with tags, auto-tags, checklist and a reminder in their time zone', async () => {
    const res = await ingestMessage(
      msg({ channel: 'telegram', externalSenderId: '1001', externalMessageId: 'tg-1', text: 'Remind me tomorrow at 8am to call the dentist #calls\n- find card\n- check hours' }),
      NOW,
    );
    assert.equal(res.status, 'saved');
    if (res.status !== 'saved') return;
    assert.equal(res.userId, alice.id);
    assert.equal(res.note.sourceChannel, 'telegram');
    assert.deepEqual(res.note.tags, ['calls', 'health']);
    assert.equal(res.note.reminders[0]!.remindAt, '2026-12-23T07:00:00.000Z'); // 8:00 in Berlin
    assert.equal(res.ack, 'Saved (#calls #health) · 2 items · Reminder set for tomorrow 8:00 AM');
  });

  it('matches phone numbers however the provider formats them', async () => {
    const res = await ingestMessage(msg({ channel: 'sms', externalSenderId: '+1 555-010-0000', externalMessageId: 'SM1', text: 'buy milk' }), NOW);
    assert.equal(res.status, 'saved');
    if (res.status === 'saved') assert.equal(res.ack, 'Saved');
  });

  it('returns the original note for a retried message instead of saving it twice', async () => {
    const first = await ingestMessage(msg({ channel: 'telegram', externalSenderId: '1001', externalMessageId: 'tg-dup', text: 'once #x' }), NOW);
    const again = await ingestMessage(msg({ channel: 'telegram', externalSenderId: '1001', externalMessageId: 'tg-dup', text: 'once #x' }), NOW);
    assert.equal(first.status, 'saved');
    assert.equal(again.status, 'duplicate');
    if (first.status === 'saved' && again.status === 'duplicate') assert.equal(again.noteId, first.note.id);
  });

  it('saves only one note when retries arrive at the same time', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        ingestMessage(msg({ channel: 'telegram', externalSenderId: '1001', externalMessageId: 'tg-race', text: 'race #race' }), NOW),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), ['duplicate', 'duplicate', 'duplicate', 'duplicate', 'saved']);
    const list = await h.call('GET', '/api/notes?tag=race', { token: (await loginAlice()).token });
    assert.equal(list.body.notes.length, 1);
  });

  it('treats the same message id on another channel as a different message', async () => {
    const res = await ingestMessage(msg({ channel: 'sms', externalSenderId: '+15550100000', externalMessageId: 'tg-dup', text: 'not a dup' }), NOW);
    assert.equal(res.status, 'saved');
  });

  it('captures email sent to the secret inbound address, subject first', async () => {
    const res = await ingestMessage(
      msg({ channel: 'email', externalSenderId: alice.inboundEmailAddress.toUpperCase(), externalMessageId: '<abc@mail>', subject: 'Invoice #finance', text: 'Pay by Friday' }),
      NOW,
    );
    assert.equal(res.status, 'saved');
    if (res.status === 'saved') {
      assert.equal(res.note.text, 'Invoice #finance\n\nPay by Friday');
      assert.equal(res.note.sourceChannel, 'email');
    }
  });

  it('parses relative dates from when the message was sent, not when it arrived', async () => {
    const res = await ingestMessage(
      msg({ channel: 'telegram', externalSenderId: '1001', text: 'remind me tomorrow at 9am to stretch', receivedAt: '2026-12-21T20:00:00Z' }),
      NOW,
    );
    assert.equal(res.status, 'saved');
    if (res.status === 'saved') {
      assert.equal(res.note.createdAt, '2026-12-21T20:00:00.000Z');
      assert.equal(res.note.reminders[0]!.remindAt, '2026-12-22T08:00:00.000Z'); // the 22nd, 9:00 Berlin
      assert.equal(res.ack, 'Saved · Reminder was due today 9:00 AM, sending it now');
    }
  });

  it('says so when a late message asks for a reminder time that has already passed', async () => {
    const res = await ingestMessage(
      msg({ channel: 'telegram', externalSenderId: '1001', text: 'remind me in 1 hour to move the car', receivedAt: '2026-12-22T06:00:00Z' }),
      NOW,
    );
    assert.equal(res.status, 'saved');
    if (res.status === 'saved') {
      assert.equal(res.note.reminders[0]!.remindAt, '2026-12-22T07:00:00.000Z');
      assert.equal(res.note.reminders[0]!.status, 'pending');
      assert.equal(res.ack, 'Saved · Reminder was due today 8:00 AM, sending it now');
    }
  });

  it('ignores unknown, unverified and web senders and empty messages without storing anything', async () => {
    const cases: Array<[InboundMessage, string]> = [
      [msg({ channel: 'telegram', externalSenderId: '999', text: 'hi' }), 'unknown_sender'],
      [msg({ channel: 'email', externalSenderId: 'wrongtoken@in.example.test', text: 'hi' }), 'unknown_sender'],
      [msg({ channel: 'whatsapp', externalSenderId: '+447700900123', text: 'hi' }), 'unverified_sender'],
      [msg({ channel: 'web', externalSenderId: alice.id, text: 'hi' }), 'unsupported_channel'],
      [msg({ channel: 'telegram', externalSenderId: '1001', text: '  \n ' }), 'empty'],
    ];
    for (const [m, reason] of cases) {
      assert.deepEqual(await ingestMessage(m, NOW), { status: 'ignored', reason }, `${m.channel} ${m.externalSenderId}`);
    }
    const bobNotes = await h.call('GET', '/api/notes', { token: (await h.call('POST', '/api/auth/login', { body: { email: 'user2@example.test', password: 'correct horse' } })).cookie! });
    assert.equal(bobNotes.body.notes.length, 0);
  });

  it('trims messages that are too long and says so', async () => {
    const res = await ingestMessage(msg({ channel: 'telegram', externalSenderId: '1001', text: 'x'.repeat(25_000) }), NOW);
    assert.equal(res.status, 'saved');
    if (res.status === 'saved') {
      assert.equal(res.note.text.length, 20_000);
      assert.equal(res.ack, 'Saved · Trimmed to 20,000 characters');
    }
  });

  async function loginAlice() {
    const res = await h.call('POST', '/api/auth/login', { body: { email: 'user1@example.test', password: 'correct horse' } });
    return { token: res.cookie! };
  }
});
