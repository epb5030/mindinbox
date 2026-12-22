import { useEffect, useMemo, useState } from 'react';
import type { NoteDto, ReminderDto } from '@mindinbox/shared';
import { ApiRequestError, remindersApi } from '../api';
import { BellIcon } from '../components/icons';
import { NoteCard } from '../components/NoteCard';
import { addDays, dateKey, formatTime, keyToDate } from '../lib/dates';
import { fetchNotes } from './fetchAll';
import { byNewest, noteMatchesScope, type ViewProps } from './types';

type Mode = 'month' | 'week';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function startOfWeek(key: string): string {
  return addDays(key, -keyToDate(key).getUTCDay());
}

function visibleRange(mode: Mode, anchor: string): { start: string; days: number } {
  if (mode === 'week') return { start: startOfWeek(anchor), days: 7 };
  const first = `${anchor.slice(0, 7)}-01`;
  return { start: startOfWeek(first), days: 42 };
}

function title(mode: Mode, anchor: string, start: string): string {
  const fmt = (key: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...opts }).format(keyToDate(key));
  if (mode === 'month') return fmt(anchor, { month: 'long', year: 'numeric' });
  return `${fmt(start, { month: 'short', day: 'numeric' })} – ${fmt(addDays(start, 6), { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

const STATUS_STYLE: Record<string, string> = {
  pending: 'text-amber-300',
  sent: 'text-emerald-300',
  done: 'text-zinc-500 line-through',
  cancelled: 'text-zinc-600 line-through',
  failed: 'text-rose-400',
};

export function CalendarView(props: ViewProps) {
  const { user, query, activeTag, scope, refreshKey, tagColors, onTagClick, onNotesChanged } = props;
  const tz = user.timezone;
  const today = dateKey(new Date(), tz);
  const [mode, setMode] = useState<Mode>('month');
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState<string>(today);
  const [notes, setNotes] = useState<NoteDto[] | null>(null);
  const [reminders, setReminders] = useState<ReminderDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const { start, days } = visibleRange(mode, anchor);
  const keys = useMemo(() => Array.from({ length: days }, (_, i) => addDays(start, i)), [start, days]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    // Fetch a day either side so time-zone shifts can't drop items at the edges.
    const from = keyToDate(addDays(start, -1)).toISOString();
    const to = keyToDate(addDays(start, days + 1)).toISOString();
    Promise.all([
      fetchNotes({
        q: query || undefined,
        tag: activeTag ?? undefined,
        from,
        to,
        archived: scope === 'archived' ? 'true' : 'false',
        pinned: scope === 'pinned' ? true : undefined,
      }),
      remindersApi.list({ status: 'all', from, to, limit: 500 }),
    ])
      .then(([n, r]) => {
        if (cancelled) return;
        setNotes(n.notes);
        setReminders(r.reminders);
      })
      .catch((err) => !cancelled && setError(err instanceof ApiRequestError ? err.message : 'Could not load the calendar.'));
    return () => {
      cancelled = true;
    };
  }, [start, days, query, activeTag, scope, refreshKey]);

  // With a search or tag filter, only show reminders that belong to matching notes.
  const filtered = Boolean(query || activeTag || scope !== 'all');
  const byDay = useMemo(() => {
    const noteIds = new Set((notes ?? []).map((n) => n.id));
    const map = new Map<string, { notes: NoteDto[]; reminders: ReminderDto[] }>();
    const slot = (k: string) => {
      let v = map.get(k);
      if (!v) map.set(k, (v = { notes: [], reminders: [] }));
      return v;
    };
    for (const n of notes ?? []) slot(dateKey(new Date(n.createdAt), tz)).notes.push(n);
    for (const r of reminders) {
      if (filtered && !(r.noteId && noteIds.has(r.noteId))) continue;
      slot(dateKey(new Date(r.remindAt), tz)).reminders.push(r);
    }
    for (const v of map.values()) v.reminders.sort((a, b) => a.remindAt.localeCompare(b.remindAt));
    return map;
  }, [notes, reminders, tz, filtered]);

  function shift(dir: -1 | 1) {
    if (mode === 'week') {
      setAnchor(addDays(anchor, dir * 7));
    } else {
      const d = keyToDate(`${anchor.slice(0, 7)}-01`);
      d.setUTCMonth(d.getUTCMonth() + dir);
      setAnchor(d.toISOString().slice(0, 10));
    }
  }

  async function updateReminder(action: () => Promise<{ reminder: ReminderDto }>) {
    try {
      const { reminder } = await action();
      setReminders((list) => list.map((r) => (r.id === reminder.id ? reminder : r)));
      setNotes((list) =>
        list?.map((n) => ({ ...n, reminders: n.reminders.map((r) => (r.id === reminder.id ? reminder : r)) })) ?? list,
      );
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not update the reminder.');
    }
  }

  function replaceNote(note: NoteDto) {
    setNotes((list) => {
      if (!list) return list;
      const rest = list.filter((n) => n.id !== note.id);
      return noteMatchesScope(note, scope) ? [...rest, note].sort(byNewest) : rest;
    });
    onNotesChanged();
  }

  const month = anchor.slice(0, 7);
  const day = byDay.get(selected);
  const navButton = 'rounded-md px-2.5 py-1 text-xs text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-900';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold text-zinc-100">{title(mode, anchor, start)}</h2>
        <button type="button" className={navButton} onClick={() => shift(-1)} aria-label="Previous">
          ←
        </button>
        <button type="button" className={navButton} onClick={() => (setAnchor(today), setSelected(today))}>
          Today
        </button>
        <button type="button" className={navButton} onClick={() => shift(1)} aria-label="Next">
          →
        </button>
        <div className="ml-2 flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800">
          {(['month', 'week'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-1 text-xs capitalize ${mode === m ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-zinc-800">
        <div className="grid grid-cols-7 border-b border-zinc-800 bg-zinc-900/60 text-center text-xs text-zinc-500">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1.5">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7" aria-busy={!notes}>
          {keys.map((key) => {
            const items = byDay.get(key);
            const inMonth = mode === 'week' || key.startsWith(month);
            const isToday = key === today;
            const entries = [
              ...(items?.reminders ?? []).map((r) => ({ id: r.id, kind: 'reminder' as const, r })),
              ...(items?.notes ?? []).map((n) => ({ id: n.id, kind: 'note' as const, n })),
            ];
            const maxShown = mode === 'month' ? 3 : 50;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelected(key)}
                aria-label={`${key}: ${items?.notes.length ?? 0} notes, ${items?.reminders.length ?? 0} reminders`}
                aria-pressed={selected === key}
                className={`flex flex-col gap-1 border-b border-r border-zinc-800/70 p-1.5 text-left align-top transition [&:nth-child(7n)]:border-r-0 ${
                  mode === 'month' ? 'min-h-24' : 'min-h-64'
                } ${selected === key ? 'bg-indigo-500/10' : 'hover:bg-zinc-900/60'} ${inMonth ? '' : 'opacity-40'}`}
              >
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                    isToday ? 'bg-indigo-500 font-semibold text-white' : 'text-zinc-400'
                  }`}
                >
                  {Number(key.slice(8))}
                </span>
                {entries.slice(0, maxShown).map((e) =>
                  e.kind === 'reminder' ? (
                    <span key={e.id} className={`flex items-center gap-1 truncate text-[11px] ${STATUS_STYLE[e.r.status] ?? ''}`}>
                      <BellIcon />
                      <span className="truncate">
                        {formatTime(e.r.remindAt, tz)} {e.r.message}
                      </span>
                    </span>
                  ) : (
                    <span key={e.id} className="flex items-center gap-1 truncate text-[11px] text-zinc-300">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: tagColors.get(e.n.tags[0] ?? '') ?? '#64748b' }}
                      />
                      <span className="truncate">{e.n.text.split('\n')[0]}</span>
                    </span>
                  ),
                )}
                {entries.length > maxShown && <span className="text-[11px] text-zinc-500">+{entries.length - maxShown} more</span>}
              </button>
            );
          })}
        </div>
      </div>

      <section aria-label="Selected day" className="space-y-3">
        <h3 className="text-sm font-medium text-zinc-300">
          {new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(keyToDate(selected))}
        </h3>
        {!day || (day.notes.length === 0 && day.reminders.length === 0) ? (
          <p className="text-sm text-zinc-500">Nothing on this day.</p>
        ) : (
          <>
            {day.reminders.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-sm">
                <span className={`inline-flex items-center gap-1.5 ${STATUS_STYLE[r.status] ?? ''}`}>
                  <BellIcon /> {formatTime(r.remindAt, tz)}
                </span>
                <span className="min-w-0 flex-1 truncate text-zinc-200">{r.message}</span>
                <span className="text-xs capitalize text-zinc-500">
                  {r.status} · {r.targetChannel}
                </span>
                {r.status === 'pending' && (
                  <>
                    <button type="button" onClick={() => updateReminder(() => remindersApi.done(r.id))} className="rounded px-2 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/10">
                      Done
                    </button>
                    <button type="button" onClick={() => updateReminder(() => remindersApi.cancel(r.id))} className="rounded px-2 py-0.5 text-xs text-zinc-400 ring-1 ring-zinc-700 hover:bg-zinc-800">
                      Cancel
                    </button>
                  </>
                )}
              </div>
            ))}
            {day.notes.map((n) => (
              <NoteCard
                key={n.id}
                note={n}
                timezone={tz}
                tagColors={tagColors}
                onChanged={replaceNote}
                onDeleted={(id) => {
                  setNotes((list) => list?.filter((x) => x.id !== id) ?? list);
                  onNotesChanged();
                }}
                onTagClick={onTagClick}
              />
            ))}
          </>
        )}
      </section>
    </div>
  );
}
