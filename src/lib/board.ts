import type { LeadSnapshot } from './leads-client';

/**
 * One row of any board (search results, history, the lead list): a post and
 * its author, in the shape the shared LeadTable renders. Every field beyond
 * id / handle / text is optional — a column shows up only when at least one
 * row carries its data (history recorded before the snapshot grew, for
 * instance).
 */
export interface BoardRow {
  /** tweet id — the React key and the dedupe identity */
  id: string;
  handle: string;
  name?: string | null;
  verified?: boolean | null;
  followers?: number | null;
  text: string;
  url?: string | null;
  createdAtIso?: string | null;
  /** intent score 0..1 */
  score?: number | null;
  /** per-post model latency in seconds, when known */
  scoreSec?: number | null;
  favorites?: number | null;
  replies?: number | null;
  views?: number | null;
}

/** The lead saved from a board row: the author plus the post as evidence. */
export function leadSnapshot(row: BoardRow, sourceQuery?: string | null): LeadSnapshot {
  return {
    handle: row.handle,
    name: row.name ?? null,
    followers: row.followers ?? null,
    verified: row.verified === true,
    postId: row.id,
    postText: row.text,
    postUrl: row.url ?? null,
    postCreatedAtIso: row.createdAtIso ?? null,
    score: row.score ?? null,
    sourceQuery: sourceQuery ?? null,
  };
}
