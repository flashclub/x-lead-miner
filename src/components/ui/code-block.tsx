'use client';

import { useTranslations } from 'next-intl';
import { CopyButton } from './copy-button';

/**
 * A code snippet the user is expected to copy (commands, URLs, JSON) with a
 * copy button pinned at its top-right — no manual text selection. The label
 * doubles as the block's accessible name.
 */
export function CodeBlock({ code, ariaLabel }: { code: string; ariaLabel?: string }) {
  const t = useTranslations('actions');
  return (
    <div className="relative mt-2">
      <pre
        aria-label={ariaLabel ?? t('copy')}
        className="overflow-x-auto rounded-md bg-surface-2 p-3 pr-14 font-mono text-sm text-text"
      >
        <code>{code}</code>
      </pre>
      <div className="absolute right-2 top-2">
        <CopyButton value={code} />
      </div>
    </div>
  );
}
