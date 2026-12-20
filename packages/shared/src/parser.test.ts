import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCaptureMessage } from './parser.js';

test('extracts hashtags, subtags, and keyword auto-tags', () => {
  const result = parseCaptureMessage('Book flight to Denver #travel #work/trips', {
    autoTagRules: [{ keyword: 'flight', tag: 'bookings' }],
  });

  assert.deepEqual(result.tags, ['travel', 'work/trips', 'bookings']);
});

test('extracts markdown checklists', () => {
  const result = parseCaptureMessage('Groceries #errands\n- Milk\n- [x] Eggs\n- [ ] Bread');

  assert.equal(result.checklist.length, 3);
  assert.equal(result.checklist[0]?.text, 'Milk');
  assert.equal(result.checklist[0]?.checked, false);
  assert.equal(result.checklist[1]?.text, 'Eggs');
  assert.equal(result.checklist[1]?.checked, true);
  assert.equal(result.checklist[2]?.text, 'Bread');
  assert.equal(result.checklist[2]?.checked, false);
});

test('extracts natural-language reminders', () => {
  const ref = new Date('2026-12-10T10:00:00.000Z');
  const result = parseCaptureMessage('Remind me tomorrow at 8am to take out the trash #home', {
    referenceDate: ref,
  });

  assert.ok(result.reminder);
  assert.equal(result.reminder.message, 'take out the trash');
  assert.deepEqual(result.tags, ['home']);
  assert.ok(new Date(result.reminder.remindAt).getTime() > ref.getTime());
});

test('ignores dates when message is not a reminder', () => {
  const result = parseCaptureMessage('Met Alex tomorrow at 8am for coffee #journal');
  assert.equal(result.reminder, null);
});

test('reads reminder times in the given time zone', () => {
  // 20 Dec 2026, 12:00 UTC. Berlin is UTC+1, New York UTC-5 in December.
  const ref = new Date('2026-12-20T12:00:00Z');
  const berlin = parseCaptureMessage('Remind me tomorrow at 8am to call mum', { referenceDate: ref, timezone: 'Europe/Berlin' });
  assert.equal(berlin.reminder?.remindAt, '2026-12-21T07:00:00.000Z');
  const ny = parseCaptureMessage('Remind me tomorrow at 8am to call mum', { referenceDate: ref, timezone: 'America/New_York' });
  assert.equal(ny.reminder?.remindAt, '2026-12-21T13:00:00.000Z');
});

test('corrects for a daylight-saving change before the reminder', () => {
  // Berlin switches from UTC+1 to UTC+2 on 28 Mar 2027.
  const ref = new Date('2027-03-25T12:00:00Z');
  const result = parseCaptureMessage('Remind me on March 30 at 9am to renew passport', { referenceDate: ref, timezone: 'Europe/Berlin' });
  assert.equal(result.reminder?.remindAt, '2027-03-30T07:00:00.000Z');
});

test('ticks and unticks checklist items by rewriting their line', async () => {
  const { setChecklistItemChecked, extractChecklist } = await import('./parser.js');
  const text = 'Groceries\r\n- Milk\r\n- [ ] Bread\r\n- [x] Eggs';
  const ticked = setChecklistItemChecked(text, 'item-2', true);
  assert.equal(ticked, 'Groceries\r\n- [x] Milk\r\n- [ ] Bread\r\n- [x] Eggs');
  assert.equal(setChecklistItemChecked(ticked!, 'item-2', false), 'Groceries\r\n- [ ] Milk\r\n- [ ] Bread\r\n- [x] Eggs');
  assert.equal(setChecklistItemChecked(text, 'item-4', false), 'Groceries\r\n- Milk\r\n- [ ] Bread\r\n- [ ] Eggs');
  assert.deepEqual(extractChecklist(ticked!).map((i) => i.checked), [true, false, true]);
  assert.equal(setChecklistItemChecked(text, 'item-1', true), null); // not a checklist line
  assert.equal(setChecklistItemChecked(text, 'item-9', true), null);
  assert.equal(setChecklistItemChecked(text, 'bogus', true), null);
});

test('nested tag helpers', async () => {
  const { tagAncestors, normalizeTagName } = await import('./parser.js');
  assert.deepEqual(tagAncestors('work/projects/q1'), ['work', 'work/projects']);
  assert.deepEqual(tagAncestors('home'), []);
  assert.equal(normalizeTagName('  #Work/Projects/ '), 'work/projects');
});

test('a reminder only uses the first line', () => {
  const result = parseCaptureMessage('Remind me tomorrow at 9am to pack\n- passport\n- charger on Friday', {
    referenceDate: new Date('2026-12-20T12:00:00Z'),
    timezone: 'UTC',
  });
  assert.equal(result.reminder?.message, 'pack');
  assert.equal(result.reminder?.remindAt, '2026-12-21T09:00:00.000Z');
  assert.equal(result.checklist.length, 2);
});
