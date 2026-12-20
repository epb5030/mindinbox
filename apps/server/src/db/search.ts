import { sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';

/**
 * Turns free-form user input into a safe FTS5 MATCH expression: every word is
 * quoted (so FTS operators and punctuation in user input can't cause syntax
 * errors), words are ANDed, and the last word is prefix-matched so results
 * update while typing. Returns null when there is nothing to search for.
 */
export function toFtsQuery(input: string): string | null {
  const terms = input
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '').replace(/^#+/, ''))
    .filter((t) => /[\p{L}\p{N}]/u.test(t));
  if (terms.length === 0) return null;
  return terms.map((t, i) => (i === terms.length - 1 ? `"${t}"*` : `"${t}"`)).join(' ');
}

export interface NoteSearchHit {
  noteId: string;
  snippet: string;
}

/** Full-text search over one user's notes, best matches first. */
export async function searchNotes(
  db: LibSQLDatabase<any>,
  userId: string,
  query: string,
  limit = 50,
): Promise<NoteSearchHit[]> {
  const match = toFtsQuery(query);
  if (!match) return [];
  return db.all<NoteSearchHit>(sql`
    SELECT note_id AS noteId,
           snippet(notes_fts, 2, '[', ']', '…', 12) AS snippet
    FROM notes_fts
    WHERE notes_fts MATCH ${match} AND user_id = ${userId}
    ORDER BY bm25(notes_fts)
    LIMIT ${limit}
  `);
}
