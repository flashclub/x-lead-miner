export type SortDir = 'desc' | 'asc';

/**
 * −1 / 1 when `a` ranks before / after `b`, 0 on a tie. Missing values
 * (undefined) sink in BOTH directions — "no score yet" is not a low score.
 * The sorting primitive under every data table (history, search results,
 * saved leads).
 */
export function rank(a: number | undefined, b: number | undefined, dir: SortDir): number {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  if (a === b) return 0;
  return (a < b ? -1 : 1) * (dir === 'asc' ? 1 : -1);
}
