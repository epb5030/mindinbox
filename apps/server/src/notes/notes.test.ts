import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createHarness } from '../test/harness.js';

const h = await createHarness();
after(() => h.close());

describe('notes API', () => {
  let token: string;
  before(async () => {
    ({ token } = await h.register({ timezone: 'Europe/Berlin' }));
    await h.call('POST', '/api/auto-tag-rules', { token, body: { keyword: 'dentist', tag: '#Health' } });
  });

  it('requires authentication on every user-scoped route', async () => {
    for (const url of ['/api/notes', '/api/notes/x', '/api/tags', '/api/auto-tag-rules', '/api/reminders']) {
      const res = await h.call('GET', url);
      assert.equal(res.status, 401, url);
    }
  });

  it('captures a note with hashtags, auto-tags, checklist and a reminder in the user time zone', async () => {
    const res = await h.call('POST', '/api/notes', {
      token,
      body: { text: 'Remind me tomorrow at 8am to call the dentist #calls/personal\n- find card\n- [x] check hours' },
    });
    assert.equal(res.status, 201);
    const note = res.body.note;
    assert.deepEqual(note.tags, ['calls/personal', 'health']);
    assert.deepEqual(note.checklistProgress, { done: 1, total: 2 });
    assert.equal(note.sourceChannel, 'web');
    assert.equal(note.reminders.length, 1);
    assert.equal(note.reminders[0].message, 'call the dentist');
    assert.equal(note.reminders[0].targetChannel, 'email');
    // 8am in Berlin is 07:00 or 06:00 UTC depending on the time of year.
    assert.match(note.reminders[0].remindAt, /T0[67]:00:00\.000Z$/);
  });

  it('rejects empty and oversized notes', async () => {
    assert.equal((await h.call('POST', '/api/notes', { token, body: { text: '   ' } })).status, 400);
    assert.equal((await h.call('POST', '/api/notes', { token, body: { text: 'x'.repeat(20_001) } })).status, 400);
  });

  it('lists with filters, search and cursor pagination', async () => {
    const { token: t } = await h.register();
    const texts = ['alpha #work', 'beta #work/projects', 'gamma #home', 'delta groceries #home', 'epsilon'];
    const ids: string[] = [];
    for (const text of texts) ids.push((await h.call('POST', '/api/notes', { token: t, body: { text } })).body.note.id);

    const all = await h.call('GET', '/api/notes', { token: t });
    assert.deepEqual(all.body.notes.map((n: any) => n.text.split(' ')[0]), ['epsilon', 'delta', 'gamma', 'beta', 'alpha']);
    assert.equal(all.body.nextCursor, null);

    const work = await h.call('GET', '/api/notes?tag=work', { token: t });
    assert.deepEqual(work.body.notes.map((n: any) => n.text), ['beta #work/projects', 'alpha #work']);

    const search = await h.call('GET', '/api/notes?q=grocer', { token: t });
    assert.deepEqual(search.body.notes.map((n: any) => n.text), ['delta groceries #home']);

    const page1 = await h.call('GET', '/api/notes?limit=2', { token: t });
    assert.equal(page1.body.notes.length, 2);
    const page2 = await h.call('GET', `/api/notes?limit=2&cursor=${page1.body.nextCursor}`, { token: t });
    const page3 = await h.call('GET', `/api/notes?limit=2&cursor=${page2.body.nextCursor}`, { token: t });
    const seen = [...page1.body.notes, ...page2.body.notes, ...page3.body.notes].map((n: any) => n.id);
    assert.deepEqual(seen.sort(), [...ids].sort());
    assert.equal(page3.body.nextCursor, null);

    await h.call('PATCH', `/api/notes/${ids[0]}`, { token: t, body: { isArchived: true } });
    await h.call('PATCH', `/api/notes/${ids[2]}`, { token: t, body: { isPinned: true } });
    assert.equal((await h.call('GET', '/api/notes', { token: t })).body.notes.length, 4);
    assert.equal((await h.call('GET', '/api/notes?archived=true', { token: t })).body.notes.length, 1);
    assert.equal((await h.call('GET', '/api/notes?archived=all', { token: t })).body.notes.length, 5);
    assert.deepEqual((await h.call('GET', '/api/notes?pinned=true', { token: t })).body.notes.map((n: any) => n.id), [ids[2]]);

    const future = new Date(Date.now() + 3_600_000).toISOString();
    assert.equal((await h.call('GET', `/api/notes?from=${encodeURIComponent(future)}`, { token: t })).body.notes.length, 0);
    assert.equal((await h.call('GET', '/api/notes?from=yesterday', { token: t })).status, 400);
  });

  it('never shows or changes another user’s notes', async () => {
    const mine = (await h.call('POST', '/api/notes', { token, body: { text: 'private #secret' } })).body.note;
    const { token: other } = await h.register();
    assert.equal((await h.call('GET', `/api/notes/${mine.id}`, { token: other })).status, 404);
    assert.equal((await h.call('PATCH', `/api/notes/${mine.id}`, { token: other, body: { isPinned: true } })).status, 404);
    assert.equal((await h.call('DELETE', `/api/notes/${mine.id}`, { token: other })).status, 404);
    assert.equal((await h.call('GET', '/api/notes?q=private', { token: other })).body.notes.length, 0);
    assert.equal((await h.call('GET', '/api/tags', { token: other })).body.tags.length, 0);
  });

  it('editing text re-derives hashtag tags but keeps tags added by hand', async () => {
    const note = (await h.call('POST', '/api/notes', { token, body: { text: 'plan trip #travel' } })).body.note;
    const tagged = await h.call('PUT', `/api/notes/${note.id}/tags`, { token, body: { tags: ['travel', '#Ideas'] } });
    assert.deepEqual(tagged.body.note.tags, ['ideas', 'travel']);

    const edited = await h.call('PATCH', `/api/notes/${note.id}`, { token, body: { text: 'plan trip #holiday\n- book hotel' } });
    assert.equal(edited.status, 200);
    assert.deepEqual(edited.body.note.tags, ['holiday', 'ideas']);
    assert.deepEqual(edited.body.note.checklistProgress, { done: 0, total: 1 });
    assert.equal((await h.call('GET', '/api/notes?q=holiday', { token })).body.notes[0].id, note.id);
  });

  it('toggles checklist items by rewriting the text', async () => {
    const note = (await h.call('POST', '/api/notes', { token, body: { text: 'Packing\n- socks\n- [ ] charger' } })).body.note;
    const itemId = note.checklist[1].id;
    const res = await h.call('PATCH', `/api/notes/${note.id}/checklist/${itemId}`, { token, body: { checked: true } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.progress, { done: 1, total: 2 });
    assert.equal(res.body.note.text, 'Packing\n- socks\n- [x] charger');
    assert.equal((await h.call('PATCH', `/api/notes/${note.id}/checklist/item-1`, { token, body: { checked: true } })).status, 404);
  });

  it('deletes a note and cancels its pending reminders', async () => {
    const note = (await h.call('POST', '/api/notes', { token, body: { text: 'Remind me in 2 hours to stretch' } })).body.note;
    const reminderId = note.reminders[0].id;
    assert.equal((await h.call('DELETE', `/api/notes/${note.id}`, { token })).status, 200);
    assert.equal((await h.call('GET', `/api/notes/${note.id}`, { token })).status, 404);
    const past = await h.call('GET', '/api/reminders?status=past', { token });
    const r = past.body.reminders.find((x: any) => x.id === reminderId);
    assert.equal(r.status, 'cancelled');
    assert.equal(r.noteId, null);
  });
});

describe('tags API', () => {
  it('lists the hierarchy with direct and nested counts, and updates tag settings', async () => {
    const { token } = await h.register();
    for (const text of ['a #work', 'b #work/projects', 'c #work/projects/q1', 'd #home']) {
      await h.call('POST', '/api/notes', { token, body: { text } });
    }
    const archived = (await h.call('POST', '/api/notes', { token, body: { text: 'old #work' } })).body.note;
    await h.call('PATCH', `/api/notes/${archived.id}`, { token, body: { isArchived: true } });

    const { tags } = (await h.call('GET', '/api/tags', { token })).body;
    const byName = Object.fromEntries(tags.map((t: any) => [t.name, t]));
    assert.deepEqual(Object.keys(byName).sort(), ['home', 'work', 'work/projects', 'work/projects/q1']);
    assert.deepEqual([byName.work.noteCount, byName.work.totalCount], [1, 3]);
    assert.deepEqual([byName['work/projects'].noteCount, byName['work/projects'].totalCount], [1, 2]);
    assert.equal(byName['work/projects/q1'].parent, 'work/projects');
    assert.equal(byName.work.parent, null);

    const patched = await h.call('PATCH', `/api/tags/${byName.home.id}`, {
      token,
      body: { color: '#10b981', sortOrder: -1, isHidden: true },
    });
    assert.equal(patched.status, 200);
    assert.deepEqual([patched.body.tag.color, patched.body.tag.isHidden], ['#10b981', true]);
    assert.equal((await h.call('GET', '/api/tags', { token })).body.tags[0].name, 'home');
    assert.equal((await h.call('PATCH', `/api/tags/${byName.home.id}`, { token, body: { color: 'red' } })).status, 400);

    const created = await h.call('POST', '/api/tags', { token, body: { name: '#Errands/Shops', color: '#f59e0b' } });
    assert.equal(created.status, 201);
    assert.deepEqual([created.body.tag.name, created.body.tag.color, created.body.tag.totalCount], ['errands/shops', '#f59e0b', 0]);

    assert.equal((await h.call('DELETE', `/api/tags/${byName.home.id}`, { token })).status, 200);
    const notes = (await h.call('GET', '/api/notes?q=d', { token })).body.notes;
    assert.ok(notes.every((n: any) => !n.tags.includes('home')));
  });
});

describe('auto-tag rules API', () => {
  it('creates, applies, updates and deletes rules', async () => {
    const { token } = await h.register();
    const rule = (await h.call('POST', '/api/auto-tag-rules', { token, body: { keyword: 'Invoice', tag: 'Finance' } })).body.rule;
    assert.equal(rule.tag, 'finance');
    assert.deepEqual((await h.call('POST', '/api/notes', { token, body: { text: 'pay invoice 42' } })).body.note.tags, ['finance']);

    const updated = await h.call('PATCH', `/api/auto-tag-rules/${rule.id}`, { token, body: { tag: 'bills' } });
    assert.equal(updated.body.rule.tag, 'bills');
    assert.deepEqual((await h.call('POST', '/api/notes', { token, body: { text: 'another invoice' } })).body.note.tags, ['bills']);

    assert.equal((await h.call('POST', '/api/auto-tag-rules', { token, body: { keyword: '', tag: 'x' } })).status, 400);
    assert.equal((await h.call('DELETE', `/api/auto-tag-rules/${rule.id}`, { token })).status, 200);
    assert.deepEqual((await h.call('GET', '/api/auto-tag-rules', { token })).body.rules, []);
  });
});

describe('reminders API', () => {
  it('creates, lists, reschedules, completes and cancels reminders', async () => {
    const { token } = await h.register();
    const soon = new Date(Date.now() + 3_600_000).toISOString();
    const later = new Date(Date.now() + 7_200_000).toISOString();
    const a = (await h.call('POST', '/api/reminders', { token, body: { message: 'later one', remindAt: later } })).body.reminder;
    const b = (await h.call('POST', '/api/reminders', { token, body: { message: 'soon one', remindAt: soon, targetChannel: 'telegram' } })).body.reminder;
    assert.equal(a.targetChannel, 'email');
    assert.equal(b.targetChannel, 'telegram');

    const upcoming = (await h.call('GET', '/api/reminders', { token })).body.reminders;
    assert.deepEqual(upcoming.map((r: any) => r.message), ['soon one', 'later one']);

    assert.equal((await h.call('POST', `/api/reminders/${a.id}/done`, { token })).body.reminder.status, 'done');
    assert.equal((await h.call('POST', `/api/reminders/${b.id}/cancel`, { token })).body.reminder.status, 'cancelled');
    assert.equal((await h.call('GET', '/api/reminders', { token })).body.reminders.length, 0);
    assert.equal((await h.call('GET', '/api/reminders?status=past', { token })).body.reminders.length, 2);

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const res = await h.call('PATCH', `/api/reminders/${b.id}`, { token, body: { remindAt: tomorrow } });
    assert.deepEqual([res.body.reminder.status, res.body.reminder.remindAt], ['pending', tomorrow]);

    assert.equal((await h.call('POST', '/api/reminders', { token, body: { message: 'x', remindAt: 'soon' } })).status, 400);
    assert.equal((await h.call('POST', '/api/reminders', { token, body: { message: 'x', remindAt: soon, noteId: 'nope' } })).status, 400);
    assert.equal((await h.call('DELETE', `/api/reminders/${a.id}`, { token })).status, 200);

    const { token: other } = await h.register();
    assert.equal((await h.call('POST', `/api/reminders/${b.id}/done`, { token: other })).status, 404);
  });

  it('handles simultaneous writes without database lock errors', async () => {
    const { token } = await h.register();
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, n) => h.call('POST', '/api/notes', { token, body: { text: `burst ${n} #burst` } })),
    );
    assert.deepEqual(created.map((r) => r.status), Array(8).fill(201));
    const updates = await Promise.all(
      created.flatMap((r) => [
        h.call('PUT', `/api/notes/${r.body.note.id}/tags`, { token, body: { tags: ['burst', 'moved'] } }),
        h.call('PATCH', `/api/notes/${r.body.note.id}`, { token, body: { isPinned: true } }),
      ]),
    );
    assert.deepEqual(updates.map((r) => r.status), Array(16).fill(200));
  });
});
