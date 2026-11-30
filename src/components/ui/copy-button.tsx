'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';

/**
 * Copy-to-clipboard button with a ✓-for-a-moment confirmation. Falls back to
 * a hidden textarea + execCommand when the async Clipboard API is missing
 * (non-secure contexts). `withText` renders the 复制/已复制 label next to the
 * glyph; default is the compact glyph-only form for code blocks.
 */
export function CopyButton({
  value,
  withText = false,
  className,
}: {
  value: string;
  withText?: boolean;
  className?: string;
}) {
  const t = useTranslations('actions');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand('copy');
        textarea.remove();
      } catch {
        ok = false;
      }
    }
    if (!ok) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  }

  const label = copied ? t('copied') : t('copy');
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-sm transition-colors',
        copied
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-border bg-surface text-text-muted hover:border-border-strong hover:text-text',
        className
      )}
    >
      <span aria-hidden="true">{copied ? '✓' : '⧉'}</span>
      {withText && <span>{label}</span>}
    </button>
  );
}
