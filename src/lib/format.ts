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

type RelativeWhenT = (key: 'minutesAgo' | 'hoursAgo' | 'daysAgo', values: { n: number }) => string;

/** "5 小时前" style relative time for client-rendered panels (person drawer).
 *  Date.now() is fine here: callers render after user interaction. */
export function relativeWhen(
  iso: string | null | undefined,
  t: RelativeWhenT
): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return '–';
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 3600) return t('minutesAgo', { n: Math.max(1, Math.floor(seconds / 60)) });
  if (seconds < 86_400) return t('hoursAgo', { n: Math.floor(seconds / 3600) });
  return t('daysAgo', { n: Math.floor(seconds / 86_400) });
}
