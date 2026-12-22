import { useMemo, useState } from 'react';
import { TAG_COLORS, type TagDto } from '@mindinbox/shared';
import { ApiRequestError, tagsApi } from '../api';
import { ChevronIcon, DotsIcon } from './icons';

export type Scope = 'all' | 'pinned' | 'archived';

interface Node {
  tag: TagDto;
  children: Node[];
}

function buildTree(tags: TagDto[]): Node[] {
  const nodes = new Map(tags.map((t) => [t.name, { tag: t, children: [] as Node[] }]));
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.tag.parent ? nodes.get(node.tag.parent) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export function TagSidebar({
  tags,
  scope,
  activeTag,
  onScope,
  onTag,
  onTagsChanged,
}: {
  tags: TagDto[];
  scope: Scope;
  activeTag: string | null;
  onScope: (scope: Scope) => void;
  onTag: (tag: string | null) => void;
  onTagsChanged: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => buildTree(tags.filter((t) => !t.isHidden)), [tags]);
  const hidden = useMemo(() => tags.filter((t) => t.isHidden), [tags]);

  async function update(tag: TagDto, body: Partial<Pick<TagDto, 'color' | 'isHidden' | 'sortOrder'>>) {
    setError(null);
    try {
      await tagsApi.update(tag.id, body);
      onTagsChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not update the tag.');
    }
  }

  async function remove(tag: TagDto) {
    if (!confirm(`Remove #${tag.name} from all notes? The notes themselves are kept.`)) return;
    try {
      await tagsApi.remove(tag.id);
      if (activeTag === tag.name) onTag(null);
      setEditing(null);
      onTagsChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete the tag.');
    }
  }

  function renderNode(node: Node, depth: number) {
    const { tag } = node;
    const isOpen = expanded.has(tag.name) || (activeTag?.startsWith(`${tag.name}/`) ?? false);
    const isActive = activeTag === tag.name;
    return (
      <li key={tag.id}>
        <div
          className={`group flex items-center gap-1 rounded-md pr-1 text-sm ${isActive ? 'bg-indigo-500/15 text-indigo-200' : 'text-zinc-300 hover:bg-zinc-900'}`}
          style={{ paddingLeft: `${depth * 12 + 4}px` }}
        >
          {node.children.length > 0 ? (
            <button
              type="button"
              aria-label={isOpen ? `Collapse ${tag.name}` : `Expand ${tag.name}`}
              onClick={() =>
                setExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(tag.name)) next.delete(tag.name);
                  else next.add(tag.name);
                  return next;
                })
              }
              className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
            >
              <ChevronIcon open={isOpen} />
            </button>
          ) : (
            <span className="w-4" />
          )}
          <button type="button" onClick={() => onTag(isActive ? null : tag.name)} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
            <span className="truncate">{tag.name.split('/').pop()}</span>
            <span className="ml-auto text-xs text-zinc-500">{tag.totalCount}</span>
          </button>
          <button
            type="button"
            aria-label={`Customize ${tag.name}`}
            onClick={() => setEditing(editing === tag.name ? null : tag.name)}
            className="rounded p-0.5 text-zinc-500 opacity-0 hover:text-zinc-200 focus:opacity-100 group-hover:opacity-100"
          >
            <DotsIcon />
          </button>
        </div>
        {editing === tag.name && (
          <div className="my-1 space-y-2 rounded-lg border border-zinc-800 bg-zinc-900 p-2" style={{ marginLeft: `${depth * 12 + 4}px` }}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tag colour">
              {TAG_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  onClick={() => update(tag, { color: c })}
                  className={`h-5 w-5 rounded-full ring-offset-2 ring-offset-zinc-900 ${tag.color === c ? 'ring-2 ring-zinc-200' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-1 text-xs">
              <button type="button" onClick={() => update(tag, { sortOrder: tag.sortOrder - 1 })} className="rounded px-2 py-1 text-zinc-300 ring-1 ring-zinc-700 hover:bg-zinc-800">
                ↑ Up
              </button>
              <button type="button" onClick={() => update(tag, { sortOrder: tag.sortOrder + 1 })} className="rounded px-2 py-1 text-zinc-300 ring-1 ring-zinc-700 hover:bg-zinc-800">
                ↓ Down
              </button>
              <button type="button" onClick={() => update(tag, { isHidden: true })} className="rounded px-2 py-1 text-zinc-300 ring-1 ring-zinc-700 hover:bg-zinc-800">
                Hide
              </button>
              <button type="button" onClick={() => remove(tag)} className="rounded px-2 py-1 text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/10">
                Delete
              </button>
            </div>
          </div>
        )}
        {isOpen && node.children.length > 0 && <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    );
  }

  const scopeButton = (value: Scope, label: string) => (
    <button
      type="button"
      onClick={() => {
        onScope(value);
        onTag(null);
      }}
      className={`w-full rounded-md px-2 py-1 text-left text-sm ${scope === value && !activeTag ? 'bg-indigo-500/15 text-indigo-200' : 'text-zinc-300 hover:bg-zinc-900'}`}
    >
      {label}
    </button>
  );

  return (
    <nav aria-label="Filters" className="space-y-4">
      <div className="space-y-0.5">
        {scopeButton('all', 'All notes')}
        {scopeButton('pinned', 'Pinned')}
        {scopeButton('archived', 'Archived')}
      </div>
      <div>
        <h2 className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Tags</h2>
        {visible.length === 0 ? (
          <p className="px-2 text-xs text-zinc-500">Add #tags to notes to organise them.</p>
        ) : (
          <ul className="space-y-0.5">{visible.map((n) => renderNode(n, 0))}</ul>
        )}
        {error && <p className="mt-2 px-2 text-xs text-rose-400">{error}</p>}
      </div>
      {hidden.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowHidden(!showHidden)} className="flex items-center gap-1 px-2 text-xs text-zinc-500 hover:text-zinc-300">
            <ChevronIcon open={showHidden} /> Hidden tags ({hidden.length})
          </button>
          {showHidden && (
            <ul className="mt-1 space-y-0.5">
              {hidden.map((t) => (
                <li key={t.id} className="flex items-center gap-2 px-2 text-sm text-zinc-500">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
                  <span className="truncate">{t.name}</span>
                  <button type="button" onClick={() => update(t, { isHidden: false })} className="ml-auto text-xs text-indigo-300 hover:text-indigo-200">
                    Show
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </nav>
  );
}
