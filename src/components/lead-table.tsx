'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  DataTable,
  ScoreBadge,
  TableHead,
  TableRow,
  Td,
  Th,
  type SortDir,
} from '@/components/ui/data-table';
import { decodeEntities, fmtCount } from '@/lib/format';
import { inlineLinkClass } from '@/components/ui/text-link';
import { cn } from '@/lib/cn';
import { rank } from '@/lib/rank';
import type { BoardRow } from '@/lib/board';

type SortKey = 'score' | 'followers' | 'time' | 'verified';
type Sort = { key: SortKey; dir: SortDir };

type RankedRow = BoardRow & {
  /** Position in the board's own order — the stable fallback for every tie. */
  index: number;
  time: number | undefined;
};

type WhenT = (key: 'minutesAgo' | 'hoursAgo' | 'daysAgo', values: { n: number }) => string;

/** Posts older than this show their date instead of "n 天前". */
const RELATIVE_WINDOW_SEC = 7 * 24 * 60 * 60;

function toTime(iso: string | null | undefined): number | undefined {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
}

/** The clicked column takes the chosen direction; every other metric breaks
 *  ties high → low (the history board's rule); the board's own order settles
 *  the rest. Missing values sink in both directions. */
function compareRows(a: RankedRow, b: RankedRow, sort: Sort): number {
  const byScore = rank(a.score ?? undefined, b.score ?? undefined, 'desc');
  const byTime = rank(a.time, b.time, 'desc');
  const byIndex = a.index - b.index;
  switch (sort.key) {
    // verified has a single direction: verified authors first, each group by score
    case 'verified':
      return (
        rank(Number(a.verified === true), Number(b.verified === true), 'desc') ||
        byScore ||
        byTime ||
        byIndex
      );
    case 'followers':
      return (
        rank(a.followers ?? undefined, b.followers ?? undefined, sort.dir) || byScore || byTime || byIndex
      );
    case 'time':
      return rank(a.time, b.time, sort.dir) || byScore || byIndex;
    default:
      return rank(a.score ?? undefined, b.score ?? undefined, sort.dir) || byTime || byIndex;
  }
}

/** "5 小时前" inside the window, the locale date beyond it; the tooltip
 *  always carries the full date. Module-level: Date.now() must not run in the
 *  component body (react-hooks/purity). */
function whenLabel(iso: string | null | undefined, locale: string, t: WhenT) {
  const ms = toTime(iso);
  if (ms === undefined) return null;
  const date = new Date(ms);
  const title = date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds >= RELATIVE_WINDOW_SEC) {
    return {
      label: date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' }),
      title,
    };
  }
  const label =
    seconds < 3600
      ? t('minutesAgo', { n: Math.max(1, Math.floor(seconds / 60)) })
      : seconds < 86_400
        ? t('hoursAgo', { n: Math.floor(seconds / 3600) })
        : t('daysAgo', { n: Math.floor(seconds / 86_400) });
  return { label, title };
}

/**
 * The one board table: search results, history and the lead list all render
 * through it, so they share columns, order and rules.
 *
 *   ☆ | 推文 | 评分 | 认证 | 粉丝 | 赞·回复·浏览 | 发布时间 | 原帖
 *
 * - The post cell keeps the user line (@handle) apart from the tweet; the
 *   open-on-X link is its own last column, never trailing the tweet.
 * - Sorting lives in the headers. Default is score high → low (this is a lead
 *   queue); a click toggles the direction, and 认证 toggles back to score order.
 * - ☆ (存为线索) appears when the view passes the saved set and a handler; the
 *   flag is per author, so every row of one handle mirrors the same state.
 * - 认证 / 粉丝 / 互动 only appear when some row carries that data.
 */
export function LeadTable({
  ariaLabel,
  rows,
  savedHandles,
  onToggleSaved,
  rowNote,
  expandedHandles,
  onToggleExpanded,
  renderExpanded,
  locale,
}: {
  /** Accessible name of the table. */
  ariaLabel: string;
  rows: BoardRow[];
  /** Both together turn on the ☆ column (存为线索). */
  savedHandles?: ReadonlySet<string>;
  onToggleSaved?: (row: BoardRow) => void;
  /** A muted line under the tweet (e.g. the query that surfaced it). */
  rowNote?: (row: BoardRow) => ReactNode;
  /** All three together turn on the person-expand column (▸) and render the
   *  expanded content as a full-width row under the post row (线索库). */
  expandedHandles?: ReadonlySet<string>;
  onToggleExpanded?: (row: BoardRow) => void;
  renderExpanded?: (row: BoardRow) => ReactNode;
  /** Formats dates beyond the relative window. */
  locale: string;
}) {
  const t = useTranslations('board');
  const [sort, setSort] = useState<Sort>({ key: 'score', dir: 'desc' });

  const has = useMemo(
    () => ({
      verified: rows.some((row) => row.verified != null),
      followers: rows.some((row) => row.followers != null),
      engagement: rows.some(
        (row) => row.favorites != null || row.replies != null || row.views != null
      ),
    }),
    [rows]
  );

  const sorted = useMemo(() => {
    const ranked: RankedRow[] = rows.map((row, index) => ({ ...row, index, time: toTime(row.createdAtIso) }));
    return ranked.sort((a, b) => compareRows(a, b, sort));
  }, [rows, sort]);

  function toggleSort(key: SortKey) {
    setSort((current) =>
      key === 'verified'
        ? current.key === 'verified'
          ? { key: 'score', dir: 'desc' }
          : { key: 'verified', dir: 'desc' }
        : current.key === key
          ? { key, dir: current.dir === 'desc' ? 'asc' : 'desc' }
          : { key, dir: 'desc' }
    );
  }

  const starColumn = Boolean(savedHandles && onToggleSaved);
  const expandColumn = Boolean(expandedHandles && onToggleExpanded && renderExpanded);
  const postUrl = (row: BoardRow) =>
    row.url || (/^\d+$/.test(row.id) && row.handle ? `https://x.com/${row.handle}/status/${row.id}` : null);

  return (
    <DataTable ariaLabel={ariaLabel}>
      <TableHead>
        {expandColumn && (
          <Th className="w-8 px-1">
            <span className="sr-only">{t('colExpand')}</span>
          </Th>
        )}
        {starColumn && (
          <Th className="w-10 px-2">
            <span className="sr-only">{t('colSave')}</span>
          </Th>
        )}
        <Th className="min-w-[260px] px-4">{t('colPost')}</Th>
        <Th
          className="w-24 px-2"
          sort={sort.key === 'score' ? sort.dir : undefined}
          onToggleSort={() => toggleSort('score')}
          title={t('sortScoreTitle')}
        >
          {t('colScore')}
        </Th>
        {has.verified && (
          <Th
            className="w-16 px-2"
            sort={sort.key === 'verified' ? sort.dir : undefined}
            onToggleSort={() => toggleSort('verified')}
            title={t('sortVerifiedTitle')}
          >
            {t('colVerified')}
          </Th>
        )}
        {has.followers && (
          <Th
            className="w-20 px-2"
            sort={sort.key === 'followers' ? sort.dir : undefined}
            onToggleSort={() => toggleSort('followers')}
            title={t('sortFollowersTitle')}
          >
            {t('colFollowers')}
          </Th>
        )}
        {has.engagement && <Th className="w-40 px-4">{t('colEngagement')}</Th>}
        <Th
          className="w-36 px-4"
          sort={sort.key === 'time' ? sort.dir : undefined}
          onToggleSort={() => toggleSort('time')}
          title={t('sortTimeTitle')}
        >
          {t('colTime')}
        </Th>
        <Th className="w-28 px-4">{t('colLink')}</Th>
      </TableHead>
      <tbody>
        {sorted.map((row) => {
          const saved = savedHandles?.has(row.handle) === true;
          const starLabel = saved ? t('leadSaved') : t('saveLead');
          const expanded = expandColumn && expandedHandles?.has(row.handle) === true;
          const expandable = expandColumn && Boolean(row.handle);
          // read only when the column is on — the guide strings are per-row
          const expandLabel = expandColumn ? (expanded ? t('collapsePerson') : t('expandPerson')) : '';
          const url = postUrl(row);
          const when = whenLabel(row.createdAtIso, locale, t);
          const scoreTitle = [t('scoreTitle'), row.scoreSec != null ? t('scoreTimeTitle', { sec: row.scoreSec.toFixed(4) }) : null]
            .filter(Boolean)
            .join('\n');
          return (
            <Fragment key={row.id}>
              <TableRow>
                {expandColumn && (
                  <Td className="px-1">
                    {expandable && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={expandLabel}
                        title={expandLabel}
                        onClick={() => onToggleExpanded?.(row)}
                        className={`inline-flex text-sm leading-none transition-colors ${
                          expanded ? 'text-accent' : 'text-text-subtle hover:text-accent'
                        }`}
                      >
                        {expanded ? '▾' : '▸'}
                      </button>
                    )}
                  </Td>
                )}
                {starColumn && (
                  <Td className="px-2">
                    {row.handle && (
                      <button
                        type="button"
                        aria-pressed={saved}
                        aria-label={starLabel}
                        title={starLabel}
                        onClick={() => onToggleSaved?.(row)}
                        className={`text-base leading-none transition-colors ${
                          saved ? 'text-accent' : 'text-text-subtle hover:text-accent'
                        }`}
                      >
                        {saved ? '★' : '☆'}
                      </button>
                    )}
                  </Td>
                )}
              <Td className="px-4">
                {/* user info on its own line — never mixed into the tweet */}
                {row.handle && (
                  <p className="text-sm text-text-muted">
                    <a
                      href={`https://x.com/${row.handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={row.name ?? undefined}
                      className="font-mono transition-colors hover:text-text"
                    >
                      @{row.handle}
                    </a>
                  </p>
                )}
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-text">
                  {row.text ? decodeEntities(row.text) : t('noPost')}
                </p>
                {rowNote?.(row)}
              </Td>
              <Td className="px-2">
                <ScoreBadge score={row.score} title={scoreTitle} />
              </Td>
              {has.verified && (
                <Td className="px-2">
                  {row.verified === true && (
                    <span aria-label={t('verified')} title={t('verified')} className="text-accent">
                      ✓
                    </span>
                  )}
                </Td>
              )}
              {has.followers && (
                <Td className="px-2 font-mono text-text-muted">
                  {fmtCount(row.followers ?? undefined)}
                </Td>
              )}
              {has.engagement && (
                <Td className="whitespace-nowrap px-4 font-mono text-text-muted">
                  {fmtCount(row.favorites ?? undefined)} · {fmtCount(row.replies ?? undefined)} ·{' '}
                  {fmtCount(row.views ?? undefined)}
                </Td>
              )}
              <Td className="px-4 text-sm text-text-muted">
                {/* relative time depends on "now": server and browser may straddle a minute */}
                {when ? (
                  <span title={when.title} suppressHydrationWarning>
                    {when.label}
                  </span>
                ) : (
                  '–'
                )}
              </Td>
              <Td className="px-4">
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn('whitespace-nowrap', inlineLinkClass)}
                  >
                    {t('openOnX')}
                  </a>
                )}
              </Td>
            </TableRow>
            {expanded && (
              <tr>
                <td colSpan={12} className="border-b border-border/60 bg-surface-2/40 p-0">
                  {renderExpanded?.(row)}
                </td>
              </tr>
            )}
          </Fragment>
        );
        })}
      </tbody>
    </DataTable>
  );
}
