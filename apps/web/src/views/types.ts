import type { NoteDto, PublicUser, TagDto } from '@mindinbox/shared';
import type { Scope } from '../components/TagSidebar';

export interface ViewProps {
  user: PublicUser;
  tags: TagDto[];
  tagColors: Map<string, string>;
  query: string;
  activeTag: string | null;
  scope: Scope;
  /** Bumped whenever notes change elsewhere (e.g. a new capture), so the view reloads. */
  refreshKey: number;
  onTagClick: (tag: string) => void;
  /** Tells the app that note data changed, so tag counts can be refreshed. */
  onNotesChanged: () => void;
}

export function noteMatchesScope(note: NoteDto, scope: Scope): boolean {
  if (scope === 'archived') return note.isArchived;
  if (scope === 'pinned') return note.isPinned && !note.isArchived;
  return !note.isArchived;
}

export function byNewest(a: NoteDto, b: NoteDto): number {
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1;
}
