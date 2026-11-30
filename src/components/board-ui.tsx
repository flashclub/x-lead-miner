'use client';

import { Fragment, type ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { Card } from '@/components/ui/card';
import { inlineLinkClass } from '@/components/ui/text-link';
import { cn } from '@/lib/cn';

/**
 * The chrome every board shares around the LeadTable: one muted status line
 * (segments separated by "·", each wrapping as a unit, with an optional
 * trailing action such as 撤销), the error line and the empty-state card.
 * Search results, history and the lead list all use these, so the three
 * pages read as one product.
 */
export function StatusLine({
  segments,
  children,
}: {
  /** Falsy segments are dropped, so callers can inline their conditions. */
  segments: Array<string | null | false | undefined>;
  /** A trailing action (button / link) after the last segment. */
  children?: ReactNode;
}) {
  const items: ReactNode[] = [
    ...segments.filter((segment): segment is string => Boolean(segment)),
    children,
  ].filter((item) => item !== null && item !== undefined && item !== false);
  if (items.length === 0) return null;

  return (
    <p
      className="flex flex-wrap items-baseline gap-x-2 font-mono text-sm text-text-subtle"
      role="status"
    >
      {items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 && <span aria-hidden="true">·</span>}
          {typeof item === 'string' ? <span className="whitespace-nowrap">{item}</span> : item}
        </Fragment>
      ))}
    </p>
  );
}

/** One shared failure line (a lead action that did not reach the server). */
export function BoardAlert({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm text-danger" role="alert">
      {children}
    </p>
  );
}

/** Empty board: what is missing, and where to go to fill it. */
export function BoardEmpty({
  children,
  ctaHref,
  ctaLabel,
}: {
  children: ReactNode;
  ctaHref?: string;
  ctaLabel?: string;
}) {
  return (
    <Card className="space-y-2">
      <p className="text-sm leading-relaxed text-text-muted">{children}</p>
      {ctaHref && ctaLabel && (
        <Link href={ctaHref} className={cn('inline-block text-sm', inlineLinkClass)}>
          {ctaLabel} →
        </Link>
      )}
    </Card>
  );
}
