import { useEffect, useMemo, useState } from 'react';
import { parseCaptureMessage, type ParsedMessage, type ViewMode } from '@mindinbox/shared';

interface ChannelHealth {
  sms: boolean;
  telegram: boolean;
  whatsapp: boolean;
  email: boolean;
}

interface LocalNote {
  id: string;
  parsed: ParsedMessage;
  createdAt: string;
}

const SAMPLE_PROMPTS = [
  'Remind me tomorrow at 8am to take out the trash #home',
  'Weekend groceries #errands\n- Milk\n- [x] Coffee beans\n- Sourdough bread',
  'Build shared-channel webhook router for SMS, Telegram, WhatsApp, and Email #mindinbox/dev',
];

export function App() {
  const [input, setInput] = useState(SAMPLE_PROMPTS[0] ?? '');
  const [view, setView] = useState<ViewMode>('feed');
  const [notes, setNotes] = useState<LocalNote[]>(() =>
    SAMPLE_PROMPTS.map((text, idx) => ({
      id: `seed-${idx + 1}`,
      parsed: parseCaptureMessage(text),
      createdAt: new Date(Date.now() - idx * 3600_000).toISOString(),
    })),
  );
  const [channels, setChannels] = useState<ChannelHealth | null>(null);

  const preview = useMemo(() => parseCaptureMessage(input), [input]);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.channels) {
          setChannels(data.channels);
        }
      })
      .catch(() => {
        // Server may not be running during isolated web preview
      });
  }, []);

  function handleCapture(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    setNotes((prev) => [
      {
        id: crypto.randomUUID(),
        parsed: parseCaptureMessage(input),
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setInput('');
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-sm font-bold text-indigo-300 ring-1 ring-indigo-500/40">
              M
            </span>
            <div>
              <h1 className="text-base font-semibold tracking-tight">MindInbox</h1>
              <p className="text-xs text-zinc-400">Multi-user brain dump · SMS · Telegram · WhatsApp · Email</p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800">
            {(['feed', 'board', 'calendar'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${
                  view === mode ? 'bg-indigo-500 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
          <form onSubmit={handleCapture} className="space-y-3">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={3}
              placeholder="Dump a thought, #tag it, add - checklist items, or type 'Remind me tomorrow at 9am to...'"
              className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {preview.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-300 ring-1 ring-indigo-500/30"
                  >
                    #{tag}
                  </span>
                ))}
                {preview.checklist.length > 0 && (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300 ring-1 ring-emerald-500/30">
                    Checklist ({preview.checklist.filter((i) => i.checked).length}/{preview.checklist.length})
                  </span>
                )}
                {preview.reminder && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-300 ring-1 ring-amber-500/30">
                    Reminder: {new Date(preview.reminder.remindAt).toLocaleString()}
                  </span>
                )}
              </div>
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
              >
                Capture
              </button>
            </div>
          </form>
        </section>

        {channels && (
          <section className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-300">Shared channels:</span>
            {Object.entries(channels).map(([name, configured]) => (
              <span
                key={name}
                className={`rounded-md px-2 py-0.5 capitalize ring-1 ${
                  configured
                    ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30'
                    : 'bg-zinc-900 text-zinc-500 ring-zinc-800'
                }`}
              >
                {name}: {configured ? 'ready' : 'unconfigured'}
              </span>
            ))}
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium capitalize text-zinc-300">{view} View (Starter Preview)</h2>
            <span className="text-xs text-zinc-500">{notes.length} notes</span>
          </div>

          <div className={view === 'board' ? 'grid gap-3 sm:grid-cols-2' : 'space-y-3'}>
            {notes.map((note) => (
              <article
                key={note.id}
                className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4 transition hover:border-zinc-700"
              >
                <p className="whitespace-pre-wrap text-sm text-zinc-100">{note.parsed.cleanText}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {note.parsed.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-300"
                    >
                      #{tag}
                    </span>
                  ))}
                  {note.parsed.reminder && (
                    <span className="text-amber-300">
                      ⏰ {new Date(note.parsed.reminder.remindAt).toLocaleString()}
                    </span>
                  )}
                  <span className="ml-auto text-zinc-500">
                    {new Date(note.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
