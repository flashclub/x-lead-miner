'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ScoreBadge } from '@/components/ui/data-table';
import { TextLink } from '@/components/ui/text-link';
import { cn } from '@/lib/cn';
import { decodeEntities, fmtCount, relativeWhen } from '@/lib/format';

interface Profile {
  handle: string;
  name: string | null;
  followers: number | null;
  verified: boolean;
  bio: string | null;
  createdAtIso: string | null;
}

interface Tweet {
  id: string;
  text: string;
  url: string | null;
  createdAtIso: string | null;
  score?: number;
  scoreSec?: number | null;
  favorites?: number | null;
  replies?: number | null;
  views?: number | null;
}

/**
 * The person dossier for the lead list (线索库) — a master-detail drawer:
 * the board stays visible behind a backdrop, the person's profile and recent
 * tweets render in a comfortable right-hand reading column with its own
 * scroll. Fetches /api/leads/timeline (≈$0.003 first time per handle,
 * 10-minute server cache), scores the tweets with the LOCAL model (free),
 * chains the cursor for older tweets. Esc / backdrop / ✕ closes.
 */
export function PersonDrawer({ handle, onClose }: { handle: string; onClose: () => void }) {
  const t = useTranslations('leads');
  const panelRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<Element | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);

  // Esc closes; the page behind stops scrolling while the drawer is open.
  useEffect(() => {
    restoreFocusRef.current = document.activeElement;
    panelRef.current?.focus();
    document.documentElement.style.overflow = 'hidden';
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.documentElement.style.overflow = '';
      (restoreFocusRef.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    (async () => {
      try {
        const response = await fetch(`/api/leads/timeline?handle=${encodeURIComponent(handle)}`);
        if (!response.ok) throw new Error(`timeline failed (HTTP ${response.status})`);
        const data = (await response.json()) as {
          profile: Profile;
          posts: Array<Tweet & { metrics: { favorites?: number; replies?: number; views?: number } }>;
          nextCursor: string | null;
        };
        if (cancelled) return;
        setProfile(data.profile);
        setTweets(
          data.posts.map((post) => ({
            id: post.id,
            text: post.text,
            url: post.url,
            createdAtIso: post.createdAtIso,
            favorites: post.metrics.favorites ?? null,
            replies: post.metrics.replies ?? null,
            views: post.metrics.views ?? null,
          }))
        );
        setNextCursor(data.nextCursor);
        setLoading(false);
        // score locally (free) once the tweets are on screen
        try {
          const scoreResponse = await fetch('/api/leads/score', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              texts: data.posts.map((post) => post.text.slice(0, 8000)),
              perItem: true,
            }),
          });
          if (!scoreResponse.ok) throw new Error('scoring failed');
          const scores = (await scoreResponse.json()) as {
            scores?: number[];
            timesSec?: number[];
          };
          if (cancelled) return;
          const list = Array.isArray(scores.scores) ? scores.scores : [];
          setTweets((current) =>
            current.map((tweet, index) => ({
              ...tweet,
              score: list[index],
              scoreSec: Array.isArray(scores.timesSec) ? scores.timesSec[index] ?? null : null,
            }))
          );
        } catch {
          // scoring is best-effort
        }
      } catch {
        if (!cancelled) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handle]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await fetch(
        `/api/leads/timeline?handle=${encodeURIComponent(handle)}&cursor=${encodeURIComponent(nextCursor)}`
      );
      if (!response.ok) throw new Error(`timeline failed (HTTP ${response.status})`);
      const data = (await response.json()) as {
        posts: Array<Tweet & { metrics: { favorites?: number; replies?: number; views?: number } }>;
        nextCursor: string | null;
      };
      setTweets((current) => [
        ...current,
        ...data.posts.map((post) => ({
          id: post.id,
          text: post.text,
          url: post.url,
          createdAtIso: post.createdAtIso,
          favorites: post.metrics.favorites ?? null,
          replies: post.metrics.replies ?? null,
          views: post.metrics.views ?? null,
        })),
      ]);
      setNextCursor(data.nextCursor);
    } catch {
      setFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('drawerTitle', { handle })}
        tabIndex={-1}
        className="absolute inset-y-0 right-0 w-full max-w-xl overflow-y-auto border-l border-border bg-bg p-5 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {loading ? (
              <p className="text-sm text-text-subtle">{t('timelineLoading')}</p>
            ) : (
              profile && (
                <>
                  <p className="text-base text-text">
                    <span className="font-display font-semibold">{profile.name ?? `@${handle}`}</span>
                    {profile.verified && (
                      <span aria-label={t('verified')} title={t('verified')} className="ml-1.5 text-accent">
                        ✓
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 font-mono text-sm text-text-muted">
                    <TextLink href={`https://x.com/${profile.handle}`}>@{profile.handle}</TextLink>
                    {' · '}
                    {fmtCount(profile.followers ?? undefined)} {t('followersLabel')}
                    {profile.createdAtIso && (
                      <> · {t('registeredAt', { date: new Date(profile.createdAtIso).toLocaleDateString() })}</>
                    )}
                  </p>
                </>
              )
            )}
          </div>
          <button
            type="button"
            aria-label={t('drawerClose')}
            title={t('drawerClose')}
            onClick={onClose}
            className="shrink-0 text-lg leading-none text-text-subtle transition-colors hover:text-text"
          >
            ✕
          </button>
        </div>

        {profile?.bio && (
          <p className="mt-3 text-sm leading-relaxed text-text-muted">{profile.bio}</p>
        )}
        {!loading && (
          <p className="mt-3 font-mono text-sm text-text-subtle">{t('timelineCost')}</p>
        )}

        {failed && <p className="mt-4 text-sm text-danger">{t('timelineError')}</p>}
        {loading && <p className="mt-4 text-sm text-text-subtle">{t('timelineLoading')}</p>}

        {!loading && tweets.length === 0 && !failed && (
          <p className="mt-4 text-sm text-text-subtle">{t('timelineEmpty')}</p>
        )}

        {tweets.length > 0 && (
          <ul className="mt-4 divide-y divide-border/60">
            {tweets.map((tweet) => (
              <li key={tweet.id} className="flex gap-3 py-3">
                <ScoreBadge
                  score={tweet.score}
                  title={tweet.score === undefined ? t('timelineScoring') : undefined}
                />
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text">
                    {decodeEntities(tweet.text)}{' '}
                    {tweet.url && (
                      <TextLink href={tweet.url} className="whitespace-nowrap">
                        {t('openOnX')}
                      </TextLink>
                    )}
                  </p>
                  <p className="mt-1 font-mono text-sm text-text-subtle">
                    {relativeWhen(tweet.createdAtIso, t)} · {fmtCount(tweet.favorites ?? undefined)} ·{' '}
                    {fmtCount(tweet.replies ?? undefined)} · {fmtCount(tweet.views ?? undefined)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {nextCursor && !loading && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className={cn(
              'mt-4 rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-text-muted transition-colors',
              'hover:border-border-strong hover:text-text disabled:opacity-50'
            )}
          >
            {loadingMore ? t('timelineLoading') : t('timelineMore')}
          </button>
        )}
      </aside>
    </div>
  );
}
