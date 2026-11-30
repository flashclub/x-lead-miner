import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import type { SortDir } from '@/lib/rank';

export type { SortDir };

/**
 * Data table shared by the history board and the lead-search results, so the
 * two data views stay one visual system: a hairline grid inside a Card with a
 * mono metadata header row (12px — the one place DESIGN.md reserves it for).
 * Extracted from history-view.tsx on 2026-11-28; its classes are unchanged.
 *
 * A header given `onToggleSort` is a real <button> carrying the direction
 * arrow; the sort state itself belongs to the caller. Horizontal padding is
 * the caller's job — a column's header and body cells must agree on it.
 *
 * The table scrolls sideways inside the card when it is narrower than its
 * columns (phones) instead of squeezing them.
 */
export function DataTable({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table aria-label={ariaLabel} className="w-full border-collapse text-left text-sm">
          {children}
        </table>
      </div>
    </Card>
  );
}

export function TableHead({ children }: { children: ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-border font-mono text-xs text-text-subtle">{children}</tr>
    </thead>
  );
}

export function Th({
  children,
  sort,
  onToggleSort,
  title,
  className,
}: {
  children: ReactNode;
  /** Active direction; omit while this column is not the sort key. */
  sort?: SortDir;
  /** Presence makes the header sortable (a button). */
  onToggleSort?: () => void;
  /** Tooltip and accessible name of the sort button. */
  title?: string;
  className?: string;
}) {
  if (!onToggleSort) {
    return <th className={cn('py-2.5 font-normal', className)}>{children}</th>;
  }
  return (
    <th
      className={cn('py-2.5 font-normal', className)}
      aria-sort={sort === 'desc' ? 'descending' : sort === 'asc' ? 'ascending' : 'none'}
    >
      <button
        type="button"
        onClick={onToggleSort}
        title={title}
        aria-label={title}
        className="font-normal transition-colors hover:text-text"
      >
        {children}
        {sort && (sort === 'desc' ? ' ↓' : ' ↑')}
      </button>
    </th>
  );
}

export function TableRow({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  /** Row-level click action (e.g. open the person drawer in the lead list).
   *  The row's own links/buttons stop propagation themselves. */
  onClick?: () => void;
}) {
  return (
    <tr
      className={cn('border-b border-border/60 align-top last:border-b-0', className)}
      onClick={onClick}
    >
      {children}
    </tr>
  );
}

export function Td({ children, className }: { children: ReactNode; className: string }) {
  return <td className={cn('py-3', className)}>{children}</td>;
}

/** Model score as a 0–100 badge (accent from 0.7 up); a dash while unscored. */
export function ScoreBadge({ score, title }: { score: number | null | undefined; title?: string }) {
  if (score === null || score === undefined) {
    return <span className="font-mono text-sm text-text-subtle">–</span>;
  }
  return (
    <span
      title={title}
      className={cn(
        'rounded bg-accent-soft px-1.5 font-mono text-sm',
        score >= 0.7 ? 'text-accent' : 'text-text-muted'
      )}
    >
      {(score * 100).toFixed(0)}
    </span>
  );
}
