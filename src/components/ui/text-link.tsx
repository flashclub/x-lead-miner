import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * The ONE style for inline action links ("去 X 查看", undo, CTAs, bare URLs
 * worth clicking). Links across pages must use it — a drifted variant is a
 * bug (unified 2026-11-30 after review). Muted handle links (@handle →
 * profile) are a different, deliberate style: font-mono, hover to text.
 */
export const inlineLinkClass = 'text-accent transition-colors hover:underline';

/** External anchor with the inline-link style: new tab, noopener, unwrap. */
export function TextLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(inlineLinkClass, className)}
    >
      {children}
    </a>
  );
}
