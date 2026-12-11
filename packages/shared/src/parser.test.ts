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
