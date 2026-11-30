'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabItem<T extends string> {
  label: ReactNode;
  value: T;
}

/**
 * Tabs — the pill container with a block that slides under the active tab,
 * after Aceternity UI's Tabs (aceternity.sveltekit.io/components/tabs,
 * adopted 2026-11-30). The original moves the block with a spring layout
 * animation and stacks the content as a fanned card deck; here the slide is
 * one CSS transform transition over an equal-width grid and the deck is left
 * out (decorative) — semantic tokens, no motion library, frozen under
 * prefers-reduced-motion (DESIGN.md animation budget). The caller renders
 * the active panel.
 *
 * Equal columns keep the slide pure CSS: the block is one column wide and
 * translates by its own width per tab.
 */
export function Tabs<T extends string>({
  ariaLabel,
  tabs,
  value,
  onChange,
  className,
}: {
  ariaLabel: string;
  tabs: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const tablistRef = useRef<HTMLDivElement>(null);
  const index = Math.max(0, tabs.findIndex((tab) => tab.value === value));

  // Left / Right move focus AND selection, as the tabs pattern expects.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    onChange(tabs[next].value);
    tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        'relative inline-grid max-w-full grid-flow-col auto-cols-fr rounded-full bg-surface-2 p-1',
        className
      )}
    >
      {/* the sliding block */}
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-1 rounded-full bg-surface transition-transform duration-300 ease-out"
        style={{ width: `calc((100% - 0.5rem) / ${tabs.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.value)}
            className={cn(
              'relative z-10 rounded-full px-4 py-2 text-sm transition-colors',
              active ? 'font-medium text-accent' : 'text-text-muted hover:text-text'
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
