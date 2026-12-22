import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { NoteDto } from '@mindinbox/shared';
import { ApiRequestError, notesApi } from '../api';
import { formatDateTime, formatRelative } from '../lib/dates';
import { ArchiveIcon, BellIcon, EditIcon, PinIcon, TrashIcon } from './icons';

const CHECKLIST_LINE = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.+)$/;
const HASHTAG = /(^|[\s(])(#[a-zA-Z0-9][a-zA-Z0-9_/-]*)/g;

export interface NoteCardProps {
  note: NoteDto;
  timezone: string;
  tagColors: Map<string, string>;
  onChanged: (note: NoteDto) => void;
  onDeleted: (id: string) => void;
  onTagClick?: (tag: string) => void;
  compact?: boolean;
  draggable?: boolean;
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
}

/** Renders text with #hashtags highlighted. */
function RichText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(HASHTAG)) {
    const start = m.index! + m[1]!.length;
    parts.push(text.slice(last, start));
    parts.push(
      <span key={start} className="text-indigo-300">
        {m[2]}
      </span>,
    );
    last = start + m[2]!.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

export function NoteCard({
  note,
  timezone,
  tagColors,
  onChanged,
  onDeleted,
  onTagClick,
  compact,
  draggable,
  onDragStart,
}: NoteCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<{ note: NoteDto }>) {
    setBusy(true);
    setError(null);
    try {
      onChanged((await action()).note);
      return true;
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Something went wrong.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(itemId: string, checked: boolean) {
    // Optimistic: tick it immediately, then replace with the server's version.
    const optimistic = {
      ...note,
      checklist: note.checklist.map((i) => (i.id === itemId ? { ...i, checked } : i)),
    };
    optimistic.checklistProgress = {
      done: optimistic.checklist.filter((i) => i.checked).length,
      total: optimistic.checklist.length,
    };
    onChanged(optimistic);
    const ok = await run(() => notesApi.toggleItem(note.id, itemId, checked));
    if (!ok) onChanged(note);
  }

  async function saveEdit() {
    if (draft.trim() === note.text.trim()) return setEditing(false);
    if (await run(() => notesApi.update(note.id, { text: draft }))) setEditing(false);
  }

  function onEditKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveEdit();
    if (e.key === 'Escape') {
      setDraft(note.text);
      setEditing(false);
    }
  }

  async function remove() {
    if (!confirm('Delete this note? This cannot be undone.')) return;
    setBusy(true);
    try {
      await notesApi.remove(note.id);
      onDeleted(note.id);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  const checked = new Map(note.checklist.map((i) => [i.id, i.checked]));
  const pendingReminders = note.reminders.filter((r) => r.status === 'pending');
  const lines = note.text.split(/\r?\n/);
  const { done, total } = note.checklistProgress;

  return (
    <article
      draggable={draggable}
      onDragStart={onDragStart}
      aria-busy={busy}
      className={`group rounded-xl border bg-zinc-900/40 p-4 transition hover:border-zinc-700 ${
        note.isPinned ? 'border-indigo-500/40' : 'border-zinc-800/90'
      } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''} ${note.isArchived ? 'opacity-70' : ''}`}
    >
      {editing ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onEditKey}
            rows={Math.min(12, Math.max(3, draft.split('\n').length + 1))}
            autoFocus
            aria-label="Edit note"
            className="w-full resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2 text-xs">
            <span className="mr-auto text-zinc-500">⌘/Ctrl+Enter to save · Esc to cancel</span>
            <button type="button" onClick={() => (setDraft(note.text), setEditing(false))} className="rounded-md px-2 py-1 text-zinc-400 hover:text-zinc-200">
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={saveEdit} className="rounded-md bg-indigo-500 px-3 py-1 font-semibold text-white hover:bg-indigo-400 disabled:opacity-60">
              Save
            </button>
          </div>
        </div>
      ) : (
        <div className={`space-y-0.5 text-sm text-zinc-100 ${compact ? 'line-clamp-[10]' : ''}`}>
          {lines.map((line, i) => {
            const m = CHECKLIST_LINE.exec(line);
            const itemId = `item-${i + 1}`;
            if (m && checked.has(itemId)) {
              const isChecked = checked.get(itemId)!;
              return (
                <label key={i} className="flex cursor-pointer items-start gap-2 py-0.5">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) => toggleItem(itemId, e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-500"
                  />
                  <span className={isChecked ? 'text-zinc-500 line-through' : ''}>
                    <RichText text={m[2]!} />
                  </span>
                </label>
              );
            }
            return (
              <p key={i} className="min-h-[1.25rem] whitespace-pre-wrap break-words">
                <RichText text={line} />
              </p>
            );
          })}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        {total > 0 && (
          <span className={`rounded-full px-2 py-0.5 ring-1 ${done === total ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30' : 'bg-zinc-800 text-zinc-300 ring-zinc-700'}`}>
            {done}/{total}
          </span>
        )}
        {note.tags.map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => onTagClick?.(tag)}
            className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-300 hover:bg-zinc-700"
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tagColors.get(tag) ?? '#6366f1' }} />
            {tag}
          </button>
        ))}
        {pendingReminders.map((r) => (
          <span key={r.id} className="inline-flex items-center gap-1 text-amber-300" title={r.message}>
            <BellIcon /> {formatDateTime(r.remindAt, timezone)}
          </span>
        ))}
        <span className="ml-auto flex items-center gap-0.5 text-zinc-500">
          <span className="mr-1" title={new Date(note.createdAt).toLocaleString()}>
            {formatRelative(note.createdAt, timezone)}
          </span>
          {!editing && (
            <span className="flex items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
              <ActionButton label={note.isPinned ? 'Unpin' : 'Pin'} active={note.isPinned} onClick={() => run(() => notesApi.update(note.id, { isPinned: !note.isPinned }))}>
                <PinIcon />
              </ActionButton>
              <ActionButton label={note.isArchived ? 'Unarchive' : 'Archive'} active={note.isArchived} onClick={() => run(() => notesApi.update(note.id, { isArchived: !note.isArchived }))}>
                <ArchiveIcon />
              </ActionButton>
              <ActionButton label="Edit" onClick={() => (setDraft(note.text), setEditing(true))}>
                <EditIcon />
              </ActionButton>
              <ActionButton label="Delete" onClick={remove} danger>
                <TrashIcon />
              </ActionButton>
            </span>
          )}
        </span>
      </div>
    </article>
  );
}

function ActionButton({
  label,
  onClick,
  children,
  active,
  danger,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`rounded-md p-1 transition hover:bg-zinc-800 ${
        active ? 'text-indigo-300' : danger ? 'hover:text-rose-400' : 'hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  );
}
