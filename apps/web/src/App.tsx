import { useEffect, useState } from 'react';
import type { PublicUser, ViewMode } from '@mindinbox/shared';
import { auth } from './api';
import { AuthScreen } from './components/AuthScreen';
import { Inbox } from './components/Inbox';
import { Settings } from './components/Settings';
import { Logo } from './components/ui';

type Page = 'inbox' | 'settings';

export function App() {
  // undefined = still checking the session, null = signed out
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [page, setPage] = useState<Page>('inbox');
  const [view, setView] = useState<ViewMode>('feed');

  useEffect(() => {
    auth
      .me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null));
  }, []);

  async function signOut() {
    await auth.logout().catch(() => undefined);
    setUser(null);
    setPage('inbox');
  }

  if (user === undefined) {
    return <div className="min-h-screen bg-zinc-950" aria-busy="true" />;
  }
  if (user === null) {
    return <AuthScreen onSignedIn={setUser} />;
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <button type="button" onClick={() => setPage('inbox')} className="flex items-center gap-3 text-left">
            <Logo />
            <div>
              <h1 className="text-base font-semibold tracking-tight">MindInbox</h1>
              <p className="text-xs text-zinc-400">{user.displayName}</p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {page === 'inbox' && (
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
            )}
            <button
              type="button"
              onClick={() => setPage(page === 'settings' ? 'inbox' : 'settings')}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-900"
            >
              {page === 'settings' ? 'Back to inbox' : 'Settings'}
            </button>
            <button
              type="button"
              onClick={signOut}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {page === 'settings' ? <Settings user={user} onUserChange={setUser} /> : <Inbox view={view} />}
      </main>
    </div>
  );
}
