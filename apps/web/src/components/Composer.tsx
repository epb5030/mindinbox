import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { parseCaptureMessage, type AutoTagRule, type NoteDto } from '@mindinbox/shared';
import { ApiRequestError, notesApi } from '../api';
import { formatDateTime } from '../lib/dates';
import { BellIcon } from './icons';

const PLACEHOLDER =
  "Dump a thought… #tag it, add '- ' checklist items, or start with 'Remind me tomorrow at 9am to…'";

export function Composer({
  timezone,
  rules,
  defaultTag,
  onCreated,
}: {
  timezone: string;
  rules: AutoTagRule[];
  /** Added to new notes while a tag filter is active, so the note shows up in the current list. */
  defaultTag?: string | null;
  onCreated: (note: NoteDto) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finalText = useMemo(() => {
    if (!defaultTag || !text.trim()) return text;
    const has = new RegExp(`(^|\\s)#${defaultTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i').test(text);
    return has ? text : `${text.trimEnd()} #${defaultTag}`;
  }, [text, defaultTag]);
  const preview = useMemo(() => parseCaptureMessage(finalText, { autoTagRules: rules, timezone }), [finalText, rules, timezone]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { note } = await notesApi.create(finalText);
      onCreated(note);
      setText('');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save the note.');
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit();
  }

  const { done, total } = { done: preview.checklist.filter((i) => i.checked).length, total: preview.checklist.length };

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      <form onSubmit={submit} className="space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
          placeholder={PLACEHOLDER}
          aria-label="New note"
          className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-h-6 flex-wrap items-center gap-1.5 text-xs" aria-live="polite">
            {preview.tags.map((tag) => (
              <span key={tag} className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-300 ring-1 ring-indigo-500/30">
                #{tag}
              </span>
            ))}
            {total > 0 && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300 ring-1 ring-emerald-500/30">
                Checklist {done}/{total}
              </span>
            )}
            {preview.reminder && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-300 ring-1 ring-amber-500/30">
                <BellIcon /> {formatDateTime(preview.reminder.remindAt, timezone)} · {preview.reminder.message}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-zinc-500 sm:inline">⌘/Ctrl+Enter</span>
            <button
              type="submit"
              disabled={busy || !text.trim()}
              className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Capture'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
