'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { CopyButton } from './copy-button';

/**
 * A snippet the user is expected to copy (commands, URLs, JSON, example
 * prompts) with a copy button pinned at its top-right — the same pattern as
 * markdown code blocks; no manual text selection. Long text passes
 * `wrap` so it breaks instead of scrolling sideways (example prompts).
 * The label doubles as the block's accessible name.
 */
export function CodeBlock({
  code,
  ariaLabel,
  wrap = false,
}: {
  code: string;
  ariaLabel?: string;
  wrap?: boolean;
}) {
  const t = useTranslations('actions');
  return (
    <div className="relative mt-2">
      <pre
        aria-label={ariaLabel ?? t('copy')}
        className={cn(
          'rounded-md bg-surface-2 p-3 pr-14 font-mono text-sm text-text',
          wrap ? 'whitespace-pre-wrap break-words' : 'overflow-x-auto'
        )}
      >
        <code>{code}</code>
      </pre>
      <div className="absolute right-2 top-2">
        <CopyButton value={code} />
      </div>
    </div>
  );
}
