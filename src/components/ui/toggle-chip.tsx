'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * On/off chip — the outline-button recipe the search composer's phrase chips
 * already use (Aceternity UI's outline buttons, rebuilt with semantic
 * tokens; see DESIGN.md). `pill` for pick-one chips, `square` for a
 * standalone on/off switch. The pressed state is the caller's.
 */
export function ToggleChip({
  pressed,
  onClick,
  children,
  shape = 'square',
  className,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  shape?: 'pill' | 'square';
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'border text-sm transition-colors',
        shape === 'pill' ? 'rounded-full px-3 py-1.5' : 'rounded-md px-2.5 py-1.5',
        pressed
          ? 'border-accent bg-accent-soft font-medium text-accent'
          : 'border-border bg-surface text-text-muted hover:border-border-strong hover:text-text',
        className
      )}
    >
      {children}
    </button>
  );
}
