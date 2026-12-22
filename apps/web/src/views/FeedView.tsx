import { useEffect, useState } from 'react';
import type { NoteDto } from '@mindinbox/shared';
import { ApiRequestError, notesApi, type NoteQuery } from '../api';
import { NoteCard } from '../components/NoteCard';
import { byNewest, noteMatchesScope, type ViewProps } from './types';

interface State {
  pinned: NoteDto[];
  notes: NoteDto[];
  cursor: string | null;
}

export function FeedView(props: ViewProps) {
  const { user, query, activeTag, scope, refreshKey, tagColors, onTagClick, onNotesChanged } = props;
  const [state, setState] = useState<State | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // In the normal feed, pinned notes get their own section at the top.
  const splitPinned = scope === 'all' && !query;

  function baseQuery(): NoteQuery {
    return {
      q: query || undefined,
      tag: activeTag ?? undefined,
      archived: scope === 'archived' ? 'true' : 'false',
      pinned: scope === 'pinned' ? true : splitPinned ? false : undefined,
    };
  }

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([
      notesApi.list(baseQuery()),
      splitPinned ? notesApi.list({ tag: activeTag ?? undefined, pinned: true, limit: 100 }) : Promise.resolve(null),
    ])
      .then(([main, pinned]) => {
        if (!cancelled) setState({ notes: main.notes, cursor: main.nextCursor, pinned: pinned?.notes ?? [] });
      })
      .catch((err) => !cancelled && setError(err instanceof ApiRequestError ? err.message : 'Could not load notes.'));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, activeTag, scope, refreshKey]);

  async function loadMore() {
    if (!state?.cursor) return;
    setLoadingMore(true);
    try {
      const page = await notesApi.list({ ...baseQuery(), cursor: state.cursor });
      setState((s) => s && { ...s, notes: [...s.notes, ...page.notes], cursor: page.nextCursor });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load more notes.');
    } finally {
      setLoadingMore(false);
    }
  }

  /** Puts an updated note in the right section (or drops it if it no longer belongs here). */
  function place(note: NoteDto) {
    setState((s) => {
      if (!s) return s;
      const pinned = s.pinned.filter((n) => n.id !== note.id);
      const notes = s.notes.filter((n) => n.id !== note.id);
      const wasHere = pinned.length !== s.pinned.length || notes.length !== s.notes.length;
      if (wasHere && noteMatchesScope(note, scope)) {
        if (splitPinned && note.isPinned) pinned.push(note);
        else notes.push(note);
      }
      return { ...s, pinned: pinned.sort(byNewest), notes: notes.sort(byNewest) };
    });
    onNotesChanged();
  }

  function drop(id: string) {
    setState((s) => s && { ...s, pinned: s.pinned.filter((n) => n.id !== id), notes: s.notes.filter((n) => n.id !== id) });
    onNotesChanged();
  }

  if (error && !state) return <p className="text-sm text-rose-400">{error}</p>;
  if (!state) return <p className="text-sm text-zinc-500">Loading…</p>;

  const card = (note: NoteDto) => (
    <NoteCard
      key={note.id}
      note={note}
      timezone={user.timezone}
      tagColors={tagColors}
      onChanged={place}
      onDeleted={drop}
      onTagClick={onTagClick}
    />
  );
  const empty = state.notes.length === 0 && state.pinned.length === 0;

  return (
    <div className="space-y-6">
      {state.pinned.length > 0 && (
        <section className="space-y-3" aria-label="Pinned notes">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Pinned</h2>
          {state.pinned.map(card)}
        </section>
      )}
      <section className="space-y-3" aria-label="Notes">
        {state.pinned.length > 0 && state.notes.length > 0 && (
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Everything else</h2>
        )}
        {empty && (
          <p className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
            {query
              ? `No notes match “${query}”.`
              : scope === 'archived'
                ? 'Nothing archived.'
                : scope === 'pinned'
                  ? 'No pinned notes yet.'
                  : 'No notes yet. Capture your first thought above.'}
          </p>
        )}
        {state.notes.map(card)}
        {error && <p className="text-sm text-rose-400">{error}</p>}
        {state.cursor && (
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full rounded-lg py-2 text-sm text-zinc-400 ring-1 ring-zinc-800 hover:bg-zinc-900 hover:text-zinc-200 disabled:opacity-60"
          >
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        )}
      </section>
    </div>
  );
}
