import type { NoteDto } from '@mindinbox/shared';
import { notesApi, type NoteQuery } from '../api';

/** Loads up to `max` notes by following cursors. Returns whether more exist. */
export async function fetchNotes(query: NoteQuery, max = 500): Promise<{ notes: NoteDto[]; truncated: boolean }> {
  const notes: NoteDto[] = [];
  let cursor: string | undefined;
  do {
    const page = await notesApi.list({ ...query, limit: 100, cursor });
    notes.push(...page.notes);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && notes.length < max);
  return { notes, truncated: Boolean(cursor) };
}
