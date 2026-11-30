import type { BoardRow } from './board';

/**
 * Advanced filters over the LOADED search results. They are client-side:
 * they narrow what is on screen, the X query itself is untouched. `null`
 * (and `false`, and an empty word list) means "off".
 */
export interface ResultFilters {
  /** 0..1 — posts scoring below this are hidden. Unscored posts wait for
   *  their score before they can pass. */
  minScore: number | null;
  verifiedOnly: boolean;
  minFollowers: number | null;
  /** only posts published within this many hours */
  maxAgeHours: number | null;
  /** raw text; the tweet must contain ANY of these words */
  includeWords: string;
  /** raw text; the tweet must contain NONE of these words */
  excludeWords: string;
  /** keep only each author's best-scoring post */
  onePerAuthor: boolean;
  /** hide authors already saved to the lead list */
  hideSaved: boolean;
}

export const NO_FILTERS: ResultFilters = {
  minScore: null,
  verifiedOnly: false,
  minFollowers: null,
  maxAgeHours: null,
  includeWords: '',
  excludeWords: '',
  onePerAuthor: false,
  hideSaved: false,
};

/** "CRM, plumber、seo" → ["crm", "plumber", "seo"] — split on spaces and
 *  commas (ASCII or full-width), lower-cased, deduped. */
export function parseWords(raw: string): string[] {
  const words = raw
    .split(/[\s,，、;；]+/)
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(words)];
}

/** How many controls are set — drives the badge and the "clear" action. */
export function countActiveFilters(filters: ResultFilters): number {
  return [
    filters.minScore !== null,
    filters.verifiedOnly,
    filters.minFollowers !== null,
    filters.maxAgeHours !== null,
    parseWords(filters.includeWords).length > 0,
    parseWords(filters.excludeWords).length > 0,
    filters.onePerAuthor,
    filters.hideSaved,
  ].filter(Boolean).length;
}

/**
 * Narrow the rows. Order is preserved (the board table sorts afterwards);
 * "one per author" keeps each author's best-scoring post among the rows that
 * passed every other filter.
 */
export function applyResultFilters(
  rows: BoardRow[],
  filters: ResultFilters,
  savedHandles: ReadonlySet<string>
): BoardRow[] {
  const include = parseWords(filters.includeWords);
  const exclude = parseWords(filters.excludeWords);
  const kept = rows.filter((row) => {
    if (filters.minScore !== null && (row.score == null || row.score < filters.minScore)) {
      return false;
    }
    if (filters.verifiedOnly && row.verified !== true) return false;
    if (filters.minFollowers !== null && (row.followers ?? 0) < filters.minFollowers) {
      return false;
    }
    if (filters.maxAgeHours !== null) {
      const ms = toTime(row.createdAtIso);
      if (ms === undefined || Date.now() - ms > filters.maxAgeHours * 3_600_000) return false;
    }
    const text = row.text.toLowerCase();
    if (include.length > 0 && !include.some((word) => text.includes(word))) return false;
    if (exclude.some((word) => text.includes(word))) return false;
    if (filters.hideSaved && savedHandles.has(row.handle)) return false;
    return true;
  });

  if (!filters.onePerAuthor) return kept;
  const best = new Map<string, BoardRow>();
  for (const row of kept) {
    const seen = best.get(row.handle);
    if (!seen || (row.score ?? -1) > (seen.score ?? -1)) best.set(row.handle, row);
  }
  return kept.filter((row) => best.get(row.handle) === row);
}

function toTime(iso: string | null | undefined): number | undefined {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
}
