import { useEffect, useMemo, useState, type DragEvent } from 'react';
import type { NoteDto, TagDto } from '@mindinbox/shared';
import { ApiRequestError, notesApi, tagsApi } from '../api';
import { NoteCard } from '../components/NoteCard';
import { fetchNotes } from './fetchAll';
import { byNewest, noteMatchesScope, type ViewProps } from './types';

const MIME = 'application/x-mindinbox-note';

/** True when `tag` is `column` or nested under it. */
function under(tag: string, column: string): boolean {
  return tag === column || tag.startsWith(`${column}/`);
}

interface Column {
  key: string;
  /** Tag a note gets when dropped here; null means "no tag in this board". */
  tag: string | null;
  label: string;
  color: string;
}

/**
 * Columns are the top-level tags (or, when a tag is selected, its direct
 * sub-tags), plus a catch-all column. Dragging a note to another column
 * swaps the source column's tag for the target's.
 */
export function BoardView(props: ViewProps) {
  const { user, tags, query, activeTag, scope, refreshKey, tagColors, onTagClick, onNotesChanged } = props;
  const [notes, setNotes] = useState<NoteDto[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchNotes({
      q: query || undefined,
      tag: activeTag ?? undefined,
      archived: scope === 'archived' ? 'true' : 'false',
      pinned: scope === 'pinned' ? true : undefined,
    })
      .then((r) => {
        if (cancelled) return;
        setNotes(r.notes);
        setTruncated(r.truncated);
      })
      .catch((err) => !cancelled && setError(err instanceof ApiRequestError ? err.message : 'Could not load notes.'));
    return () => {
      cancelled = true;
    };
  }, [query, activeTag, scope, refreshKey]);

  const columns = useMemo<Column[]>(() => {
    const parent = activeTag;
    const childTags = tags.filter((t: TagDto) => !t.isHidden && t.parent === parent);
    const cols: Column[] = childTags.map((t) => ({
      key: t.name,
      tag: t.name,
      label: parent ? t.name.slice(parent.length + 1) : t.name,
      color: t.color,
    }));
    cols.push({
      key: '__rest__',
      tag: parent,
      label: parent ? `#${parent} (no sub-tag)` : 'Untagged',
      color: parent ? (tagColors.get(parent) ?? '#64748b') : '#64748b',
    });
    return cols;
  }, [tags, activeTag, tagColors]);

  const grouped = useMemo(() => {
    const map = new Map<string, NoteDto[]>(columns.map((c) => [c.key, []]));
    for (const note of notes ?? []) {
      let placed = false;
      for (const col of columns) {
        if (col.key !== '__rest__' && note.tags.some((t) => under(t, col.tag!))) {
          map.get(col.key)!.push(note);
          placed = true;
        }
      }
      if (!placed) map.get('__rest__')!.push(note);
    }
    return map;
  }, [notes, columns]);

  function replace(note: NoteDto) {
    setNotes((list) => {
      if (!list) return list;
      const rest = list.filter((n) => n.id !== note.id);
      return noteMatchesScope(note, scope) ? [...rest, note].sort(byNewest) : rest;
    });
    onNotesChanged();
  }

  async function moveNote(noteId: string, from: string, to: Column) {
    const note = notes?.find((n) => n.id === noteId);
    const source = columns.find((c) => c.key === from);
    if (!note || !source || source.key === to.key) return;
    // Drop the tags that put the note in the source column, then add the target's.
    let next = source.key === '__rest__' ? note.tags : note.tags.filter((t) => !under(t, source.tag!));
    if (to.tag && !next.some((t) => under(t, to.tag!))) next = [...next, to.tag];
    if (!to.tag && source.tag) next = next.filter((t) => !under(t, source.tag!));
    const optimistic = { ...note, tags: [...next].sort() };
    replace(optimistic);
    try {
      replace((await notesApi.setTags(note.id, next)).note);
    } catch (err) {
      replace(note);
      setError(err instanceof ApiRequestError ? err.message : 'Could not move the note.');
    }
  }

  function onDrop(e: DragEvent, col: Column) {
    e.preventDefault();
    setDragOver(null);
    const raw = e.dataTransfer.getData(MIME);
    if (!raw) return;
    const { id, from } = JSON.parse(raw) as { id: string; from: string };
    void moveNote(id, from, col);
  }

  async function addColumn() {
    const name = prompt(activeTag ? `New sub-tag of #${activeTag}:` : 'New column (tag name):')?.trim().replace(/^#/, '');
    if (!name) return;
    try {
      await tagsApi.create(activeTag ? `${activeTag}/${name}` : name);
      onNotesChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not create the column.');
    }
  }

  if (error && !notes) return <p className="text-sm text-rose-400">{error}</p>;
  if (!notes) return <p className="text-sm text-zinc-500">Loading…</p>;

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {truncated && <p className="text-xs text-zinc-500">Showing the 500 most recent notes. Narrow it down with search or a tag.</p>}
      <div className="flex gap-4 overflow-x-auto pb-4">
        {columns.map((col) => {
          const items = grouped.get(col.key) ?? [];
          return (
            <section
              key={col.key}
              aria-label={`${col.label} column`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(MIME)) {
                  e.preventDefault();
                  setDragOver(col.key);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(null);
              }}
              onDrop={(e) => onDrop(e, col)}
              className={`flex w-72 shrink-0 flex-col gap-3 rounded-xl border p-3 transition ${
                dragOver === col.key ? 'border-indigo-500/60 bg-indigo-500/5' : 'border-zinc-800 bg-zinc-900/30'
              }`}
            >
              <header className="flex items-center gap-2 text-sm font-medium text-zinc-200">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                <span className="truncate">{col.label}</span>
                <span className="ml-auto text-xs text-zinc-500">{items.length}</span>
              </header>
              {items.length === 0 && <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-600">Drop notes here</p>}
              {items.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  compact
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(MIME, JSON.stringify({ id: note.id, from: col.key }));
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  timezone={user.timezone}
                  tagColors={tagColors}
                  onChanged={replace}
                  onDeleted={(id) => {
                    setNotes((list) => list?.filter((n) => n.id !== id) ?? list);
                    onNotesChanged();
                  }}
                  onTagClick={onTagClick}
                />
              ))}
            </section>
          );
        })}
        <button
          type="button"
          onClick={addColumn}
          className="h-12 w-48 shrink-0 rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-500 hover:border-zinc-700 hover:text-zinc-300"
        >
          + Add column
        </button>
      </div>
    </div>
  );
}
