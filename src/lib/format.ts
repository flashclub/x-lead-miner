/** 1234 → "1.2k", 1_234_567 → "1.2M"; a missing count renders as "–".
 *  Shared by every data table (search results, saved leads). */
export function fmtCount(count: number | undefined): string {
  if (count === undefined) return '–';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** X hands out tweet text HTML-escaped ("Firestick &amp; Smart TV"). Decode
 *  the five basic entities once for display — a tweet that really contains
 *  "&amp;" arrives double-escaped and survives as "&amp;". */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
}
