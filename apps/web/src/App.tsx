import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AutoTagRuleDto, PublicUser, TagDto, ViewMode } from '@mindinbox/shared';
import { auth, rulesApi, tagsApi } from './api';
import { AuthScreen } from './components/AuthScreen';
import { Composer } from './components/Composer';
import { SearchIcon } from './components/icons';
import { Settings } from './components/Settings';
import { TagSidebar, type Scope } from './components/TagSidebar';
import { Logo } from './components/ui';
import { useDebounced } from './lib/useDebounced';
import { BoardView } from './views/BoardView';
import { CalendarView } from './views/CalendarView';
import { FeedView } from './views/FeedView';
import type { ViewProps } from './views/types';

type Page = 'inbox' | 'settings';
const VIEWS: ViewMode[] = ['feed', 'board', 'calendar'];

function initialView(): ViewMode {
  const saved = localStorage.getItem('mindinbox.view') as ViewMode | null;
  return saved && VIEWS.includes(saved) ? saved : 'feed';
}

export function App() {
  // undefined = still checking the session, null = signed out
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);

  useEffect(() => {
    auth
      .me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null));
  }, []);

  if (user === undefined) return <div className="min-h-screen bg-zinc-950" aria-busy="true" />;
  if (user === null) return <AuthScreen onSignedIn={setUser} />;
  return <Workspace user={user} onUserChange={setUser} onSignedOut={() => setUser(null)} />;
}

function Workspace({
  user,
  onUserChange,
  onSignedOut,
}: {
  user: PublicUser;
  onUserChange: (user: PublicUser) => void;
  onSignedOut: () => void;
}) {
  const [page, setPage] = useState<Page>('inbox');
  const [view, setView] = useState<ViewMode>(initialView);
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim(), 200);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>('all');
  const [tags, setTags] = useState<TagDto[]>([]);
  const [rules, setRules] = useState<AutoTagRuleDto[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const loadTags = useCallback(() => {
    tagsApi
      .list()
      .then((r) => setTags(r.tags))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadTags();
    rulesApi
      .list()
      .then((r) => setRules(r.rules))
      .catch(() => undefined);
  }, [loadTags]);

  useEffect(() => localStorage.setItem('mindinbox.view', view), [view]);

  // "/" focuses search, like many web apps.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        e.preventDefault();
        setPage('inbox');
        searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const tagColors = useMemo(() => new Map(tags.map((t) => [t.name, t.color])), [tags]);
  const composerRules = useMemo(() => rules.map((r) => ({ keyword: r.keyword, tag: r.tag })), [rules]);

  async function signOut() {
    await auth.logout().catch(() => undefined);
    onSignedOut();
  }

  function selectTag(tag: string | null) {
    setActiveTag(tag);
    if (tag && scope !== 'archived') setScope('all');
    setPage('inbox');
    setSidebarOpen(false);
  }

  const viewProps: ViewProps = {
    user,
    tags,
    tagColors,
    query,
    activeTag,
    scope,
    refreshKey,
    onTagClick: selectTag,
    onNotesChanged: loadTags,
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-10 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <button type="button" onClick={() => setPage('inbox')} className="flex items-center gap-3 text-left">
            <Logo />
            <div className="hidden sm:block">
              <h1 className="text-base font-semibold tracking-tight">MindInbox</h1>
              <p className="text-xs text-zinc-400">{user.displayName}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="rounded-md px-2.5 py-1.5 text-xs text-zinc-300 ring-1 ring-zinc-800 lg:hidden"
            aria-expanded={sidebarOpen}
          >
            Tags
          </button>

          <label className="relative order-last w-full sm:order-none sm:w-auto sm:flex-1">
            <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-zinc-500">
              <SearchIcon />
            </span>
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage('inbox');
              }}
              placeholder="Search notes…  ( / )"
              aria-label="Search notes"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <nav className="flex items-center gap-1 rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800" aria-label="View">
            {VIEWS.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setView(mode);
                  setPage('inbox');
                }}
                aria-pressed={page === 'inbox' && view === mode}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${
                  page === 'inbox' && view === mode ? 'bg-indigo-500 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </nav>
          <button
            type="button"
            onClick={() => setPage(page === 'settings' ? 'inbox' : 'settings')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ring-1 ring-zinc-800 hover:bg-zinc-900 ${page === 'settings' ? 'text-indigo-200' : 'text-zinc-300'}`}
          >
            Settings
          </button>
          <button type="button" onClick={signOut} className="rounded-md px-2 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200">
            Sign out
          </button>
        </div>
      </header>

      {page === 'settings' ? (
        <main className="mx-auto max-w-3xl px-4 py-6">
          <Settings user={user} onUserChange={onUserChange} rules={rules} onRulesChange={setRules} />
        </main>
      ) : (
        <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
          <aside className={`${sidebarOpen ? 'block' : 'hidden'} w-full shrink-0 lg:block lg:w-56`}>
            <div className="lg:sticky lg:top-20">
              <TagSidebar
                tags={tags}
                scope={scope}
                activeTag={activeTag}
                onScope={setScope}
                onTag={selectTag}
                onTagsChanged={() => {
                  loadTags();
                  setRefreshKey((k) => k + 1);
                }}
              />
            </div>
          </aside>

          <main className={`min-w-0 flex-1 space-y-5 ${sidebarOpen ? 'hidden lg:block' : ''}`}>
            {(activeTag || query || scope !== 'all') && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span>Showing</span>
                {scope !== 'all' && <FilterChip label={scope === 'pinned' ? 'Pinned' : 'Archived'} onClear={() => setScope('all')} />}
                {activeTag && <FilterChip label={`#${activeTag}`} onClear={() => setActiveTag(null)} />}
                {query && <FilterChip label={`“${query}”`} onClear={() => setSearch('')} />}
              </div>
            )}

            {scope !== 'archived' && view !== 'calendar' && (
              <Composer
                timezone={user.timezone}
                rules={composerRules}
                defaultTag={activeTag}
                onCreated={() => {
                  loadTags();
                  setRefreshKey((k) => k + 1);
                }}
              />
            )}

            {view === 'feed' && <FeedView {...viewProps} />}
            {view === 'board' && <BoardView {...viewProps} />}
            {view === 'calendar' && <CalendarView {...viewProps} />}
          </main>
        </div>
      )}
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-zinc-800 py-0.5 pl-2.5 pr-1 text-zinc-200">
      {label}
      <button type="button" onClick={onClear} aria-label={`Clear ${label}`} className="rounded-full px-1 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100">
        ×
      </button>
    </span>
  );
}
