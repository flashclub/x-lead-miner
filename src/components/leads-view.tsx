'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BoardAlert, BoardEmpty, StatusLine } from '@/components/board-ui';
import { LeadTable } from '@/components/lead-table';
import { ScoreBadge } from '@/components/ui/data-table';
import { TextLink } from '@/components/ui/text-link';
import { inlineLinkClass } from '@/components/ui/text-link';
import { decodeEntities, fmtCount } from '@/lib/format';
import { leadSnapshot, type BoardRow } from '@/lib/board';
import { useSavedLeads } from '@/lib/use-saved-leads';

/**
 * One row of the lead list. Stored per (owner, handle) in x_lead_miner_lead
 * (see src/lib/leads.ts); the post is the one that surfaced the author when
 * they were saved from a board.
 */
export interface Lead {
  handle: string;
  name: string | null;
  followers: number | null;
  verified: boolean;
  postId: string | null;
  postText: string | null;
  postUrl: string | null;
  postCreatedAtIso: string | null;
  score: number | null;
  sourceQuery: string | null;
  savedAtIso: string;
}

function toRow(lead: Lead): BoardRow {
  return {
    // no post recorded → the handle is the identity
    id: lead.postId ?? lead.handle,
    handle: lead.handle,
    name: lead.name,
    verified: lead.verified,
    followers: lead.followers,
    text: lead.postText ?? '',
    url: lead.postUrl,
    createdAtIso: lead.postCreatedAtIso,
    score: lead.score,
  };
}

/** One fetched tweet of a person, with the locally-computed intent score. */
interface PersonTweet extends BoardRow {
  scoring: boolean;
}

interface PersonData {
  profile: {
    handle: string;
    name: string | null;
    followers: number | null;
    verified: boolean;
    bio: string | null;
    createdAtIso: string | null;
  };
  tweets: PersonTweet[];
  nextCursor: string | null;
}

type WhenT = (key: 'minutesAgo' | 'hoursAgo' | 'daysAgo', values: { n: number }) => string;

/** Module-level: Date.now() must not run during render (react-hooks/purity). */
function whenLabel(iso: string | null | undefined, t: WhenT): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return '–';
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 3600) return t('minutesAgo', { n: Math.max(1, Math.floor(seconds / 60)) });
  if (seconds < 86_400) return t('hoursAgo', { n: Math.floor(seconds / 3600) });
  return t('daysAgo', { n: Math.floor(seconds / 86_400) });
}

/**
 * The lead list ("线索库") on the shared board table, now person-centric:
 * every row expands (▸) into the person's profile and recent tweets (fetched
 * via /api/leads/timeline, ≈$0.003 first time, cached server-side 10 min),
 * each tweet scored by the local model so the user can judge the person's
 * intent level before reaching out. ★ = saved; unstar removes, with undo.
 */
export function LeadsView({ leads, locale }: { leads: Lead[]; locale: string }) {
  const t = useTranslations('leads');
  const board = useTranslations('board');

  // Server truth flows in via props; removals / undos mutate this local copy.
  const [allLeads, setAllLeads] = useState(leads);
  useEffect(() => setAllLeads(leads), [leads]);
  const saved = useSavedLeads(leads.map((lead) => lead.handle));
  const [removed, setRemoved] = useState<Lead | null>(null);

  const rows = useMemo(() => allLeads.map(toRow), [allLeads]);
  const byHandle = useMemo(() => new Map(allLeads.map((lead) => [lead.handle, lead])), [allLeads]);
  const savedHandles = useMemo(() => new Set(allLeads.map((lead) => lead.handle)), [allLeads]);

  // Person view: which rows are expanded + fetched data per handle.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [people, setPeople] = useState<Record<string, PersonData | 'error'>>({});
  const [loadingPerson, setLoadingPerson] = useState<ReadonlySet<string>>(() => new Set());
  const [loadingMore, setLoadingMore] = useState<ReadonlySet<string>>(() => new Set());

  const setPersonLoading = (handle: string, on: boolean) =>
    setLoadingPerson((current) => {
      const next = new Set(current);
      if (on) next.add(handle);
      else next.delete(handle);
      return next;
    });

  /** Score fetched tweets LOCALLY (free) and merge the scores in. */
  async function scoreTweets(handle: string, tweets: PersonTweet[]) {
    if (tweets.length === 0) return;
    setPeople((current) => ({
      ...current,
      [handle]: {
        ...(current[handle] as PersonData),
        tweets: tweets.map((tweet) => ({ ...tweet, scoring: true })),
      },
    }));
    try {
      const response = await fetch('/api/leads/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts: tweets.map((tweet) => tweet.text.slice(0, 8000)),
          perItem: true,
        }),
      });
      if (!response.ok) throw new Error(`scoring failed (HTTP ${response.status})`);
      const data = (await response.json()) as { scores?: number[]; timesSec?: number[] };
      const scores = Array.isArray(data.scores) ? data.scores : [];
      setPeople((current) => {
        const person = current[handle];
        if (!person || person === 'error') return current;
        return {
          ...current,
          [handle]: {
            ...person,
            tweets: person.tweets.map((tweet, index) => ({
              ...tweet,
              score: scores[index] ?? undefined,
              scoreSec: Array.isArray(data.timesSec) ? data.timesSec[index] ?? null : null,
              scoring: false,
            })),
          },
        };
      });
    } catch {
      // scoring is best-effort — leave the tweets unscored
      setPeople((current) => {
        const person = current[handle];
        if (!person || person === 'error') return current;
        return {
          ...current,
          [handle]: { ...person, tweets: person.tweets.map((tweet) => ({ ...tweet, scoring: false })) },
        };
      });
    }
  }

  async function fetchPerson(handle: string, cursor?: string) {
    const params = new URLSearchParams({ handle });
    if (cursor) params.set('cursor', cursor);
    const response = await fetch(`/api/leads/timeline?${params.toString()}`);
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? `timeline failed (HTTP ${response.status})`);
    }
    const data = (await response.json()) as {
      profile: PersonData['profile'];
      posts: Array<{
        id: string;
        text: string;
        url: string;
        createdAtIso: string | null;
        metrics: { favorites?: number; replies?: number; views?: number };
      }>;
      nextCursor: string | null;
      cached: boolean;
    };
    const tweets: PersonTweet[] = data.posts.map((post) => ({
      id: post.id,
      handle,
      text: post.text,
      url: post.url,
      createdAtIso: post.createdAtIso,
      score: undefined,
      favorites: post.metrics.favorites ?? null,
      replies: post.metrics.replies ?? null,
      views: post.metrics.views ?? null,
      scoring: false,
    }));

    setPeople((current) => {
      const previous = !cursor && current[handle] !== 'error' ? current[handle] : undefined;
      const person: PersonData = previous
        ? { ...previous, profile: data.profile }
        : { profile: data.profile, tweets, nextCursor: data.nextCursor };
      if (cursor) {
        const person2 = current[handle];
        if (person2 && person2 !== 'error') {
          return {
            ...current,
            [handle]: {
              ...person2,
              tweets: [...person2.tweets, ...tweets],
              nextCursor: data.nextCursor,
            },
          };
        }
      }
      return { ...current, [handle]: person };
    });
    if (!cursor) void scoreTweets(handle, tweets);
  }

  async function toggleExpanded(row: BoardRow) {
    const handle = row.handle;
    if (!handle) return;
    const isOpen = expanded.has(handle);
    setExpanded((current) => {
      const next = new Set(current);
      if (isOpen) next.delete(handle);
      else next.add(handle);
      return next;
    });
    if (isOpen) return;
    // first expand: fetch (or reuse) the person's profile + tweets
    if (people[handle] && people[handle] !== 'error') return;
    setPersonLoading(handle, true);
    try {
      await fetchPerson(handle);
    } catch {
      setPeople((current) => ({ ...current, [handle]: 'error' }));
    } finally {
      setPersonLoading(handle, false);
    }
  }

  async function loadMore(handle: string) {
    const person = people[handle];
    if (!person || person === 'error' || !person.nextCursor) return;
    setLoadingMore((current) => new Set(current).add(handle));
    try {
      await fetchPerson(handle, person.nextCursor);
    } catch {
      setPeople((current) => ({ ...current, [handle]: 'error' }));
    } finally {
      setLoadingMore((current) => {
        const next = new Set(current);
        next.delete(handle);
        return next;
      });
    }
  }

  async function unstar(row: BoardRow) {
    const lead = byHandle.get(row.handle);
    if (!lead) return;
    setAllLeads((current) => current.filter((item) => item.handle !== lead.handle));
    const ok = await saved.toggle(leadSnapshot(row, lead.sourceQuery));
    if (!ok) {
      setAllLeads((current) =>
        current.some((item) => item.handle === lead.handle) ? current : [...current, lead]
      );
      return;
    }
    setRemoved(lead);
  }

  async function undo() {
    if (!removed) return;
    const lead = removed;
    setRemoved(null);
    const ok = await saved.toggle(leadSnapshot(toRow(lead), lead.sourceQuery));
    if (ok) {
      setAllLeads((current) =>
        current.some((item) => item.handle === lead.handle) ? current : [...current, lead]
      );
    }
  }

  function dateLabel(iso: string): string {
    return new Date(iso).toLocaleDateString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  /** The person panel rendered under an expanded row: profile header, then
   *  their recent tweets with local intent scores. */
  function renderPerson(row: BoardRow) {
    const handle = row.handle;
    const person = people[handle];
    const loading = loadingPerson.has(handle);
    return (
      <div className="space-y-3 p-4">
        {loading && <p className="text-sm text-text-subtle">{t('timelineLoading')}</p>}
        {!loading && person === 'error' && <BoardAlert>{t('timelineError')}</BoardAlert>}
        {!loading && person && person !== 'error' && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-sm text-text">
                <span className="font-medium">{person.profile.name ?? `@${handle}`}</span>
                {person.profile.verified && (
                  <span className="ml-1.5 text-accent" title={t('verified')}>
                    ✓
                  </span>
                )}
                <span className="ml-2 font-mono text-sm text-text-muted">
                  {fmtCount(person.profile.followers ?? undefined)} {t('followersLabel')}
                </span>
                {person.profile.createdAtIso && (
                  <span className="ml-2 text-sm text-text-subtle">
                    {t('registeredAt', { date: dateLabel(person.profile.createdAtIso) })}
                  </span>
                )}
              </p>
              <span className="ml-auto font-mono text-sm text-text-subtle">{t('timelineCost')}</span>
            </div>
            {person.profile.bio && (
              <p className="text-sm leading-relaxed text-text-muted">{person.profile.bio}</p>
            )}
            {person.tweets.length === 0 ? (
              <p className="text-sm text-text-subtle">{t('timelineEmpty')}</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {person.tweets.map((tweet) => (
                  <li key={tweet.id} className="flex gap-3 py-3">
                    <ScoreBadge
                      score={tweet.score}
                      title={tweet.scoring ? t('timelineScoring') : undefined}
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
                        {whenLabel(tweet.createdAtIso, t)} ·{' '}
                        {fmtCount(tweet.favorites ?? undefined)} · {fmtCount(tweet.replies ?? undefined)} ·{' '}
                        {fmtCount(tweet.views ?? undefined)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {person.nextCursor && (
              <button
                type="button"
                disabled={loadingMore.has(handle)}
                onClick={() => void loadMore(handle)}
                className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-50"
              >
                {loadingMore.has(handle) ? t('timelineLoading') : t('timelineMore')}
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  /** Under the tweet: where the lead came from, and when it was saved. */
  function rowNote(row: BoardRow) {
    const lead = byHandle.get(row.handle);
    if (!lead) return null;
    const parts = [lead.sourceQuery, board('savedAt', { date: dateLabel(lead.savedAtIso) })].filter(
      Boolean
    );
    return <p className="mt-0.5 font-mono text-sm text-text-subtle">{parts.join(' · ')}</p>;
  }

  return (
    <div className="space-y-4">
      <StatusLine segments={[t('count', { n: rows.length })]}>
        {removed && (
          <>
            {t('removed', { handle: removed.handle })}{' '}
            <button
              type="button"
              onClick={() => void undo()}
              className={inlineLinkClass}
            >
              {t('undo')}
            </button>
          </>
        )}
      </StatusLine>
      {saved.failed && <BoardAlert>{board('leadActionFailed')}</BoardAlert>}

      {rows.length === 0 ? (
        <BoardEmpty ctaHref="/dashboard" ctaLabel={t('emptyCta')}>
          {t('empty')}
        </BoardEmpty>
      ) : (
        <LeadTable
          ariaLabel={t('tableLabel')}
          rows={rows}
          savedHandles={savedHandles}
          onToggleSaved={(row) => void unstar(row)}
          expandedHandles={expanded}
          onToggleExpanded={(row) => void toggleExpanded(row)}
          renderExpanded={renderPerson}
          rowNote={rowNote}
          locale={locale}
        />
      )}
    </div>
  );
}
