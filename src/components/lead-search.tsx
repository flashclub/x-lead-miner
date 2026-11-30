'use client';

import { useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { BoardAlert, BoardEmpty, StatusLine } from '@/components/board-ui';
import { LeadTable } from '@/components/lead-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Segmented } from '@/components/ui/segmented';
import { SelectMenu, type SelectMenuOption } from '@/components/ui/select-menu';
import { Tabs } from '@/components/ui/tabs';
import { ToggleChip } from '@/components/ui/toggle-chip';
import { LoginRequiredModal } from '@/components/login-required-modal';
import { SearchComposer } from '@/components/search-composer';
import { leadSnapshot, type BoardRow } from '@/lib/board';
import { cn } from '@/lib/cn';
import {
  applyResultFilters,
  countActiveFilters,
  NO_FILTERS,
  type ResultFilters,
} from '@/lib/result-filters';
import { useSavedLeads } from '@/lib/use-saved-leads';
import type { XPost } from '@/lib/x-api';

type SearchType = 'Latest' | 'Top';

/** The two search modes behind the tab switch. */
type SearchMode = 'noProduct' | 'withProduct';

const DEFAULT_RAW_QUERY = '"anyone recommend" lang:en -filter:replies';

/** Server-reported free-quota state. `limit` is null for signed-in users
 *  (no cap until billing exists). */
type Quota = { used: number; limit: number | null; loggedIn: boolean };

/** Report async model scores back to the stored history run (fire-and-forget
 *  — history is secondary and must never surface as a search error). */
function reportScores(runId: string, batch: XPost[], scores: number[], timesSec?: number[]) {
  void fetch('/api/history/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runId,
      scores: batch.map((post, index) => ({
        id: post.id,
        score: scores[index],
        sec: timesSec?.[index] ?? null,
      })),
    }),
  }).catch(() => {});
}

/** The shared board table renders a post as its author + evidence row. */
function postToRow(post: XPost): BoardRow {
  return {
    id: post.id,
    handle: post.author.handle,
    name: post.author.name,
    verified: post.author.verified,
    followers: post.author.followers,
    text: post.text,
    url: post.url,
    createdAtIso: post.createdAtIso,
    score: post.intentScore ?? null,
    scoreSec: post.intentScoreSec ?? null,
    favorites: post.metrics.favorites,
    replies: post.metrics.replies,
    views: post.metrics.views,
  };
}

export function LeadSearch({
  initialQuota = null,
  initialGateOpen = false,
  enabledProviders = [],
  savedHandles = [],
}: {
  /** Server-computed usage, pre-set when the visitor already hit the gate. */
  initialQuota?: Quota | null;
  /** True when the server already knows this visitor is over the free quota —
   *  the modal opens on page load instead of waiting for a failed search. */
  initialGateOpen?: boolean;
  enabledProviders?: readonly string[];
  /** Handles already in the visitor's lead list (线索库) — their rows start ★. */
  savedHandles?: readonly string[];
}) {
  const t = useTranslations('leadSearch');
  const board = useTranslations('board');
  const locale = useLocale();
  const [posts, setPosts] = useState<XPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  /** Model time spent on the CURRENT result list: the batches' wall-clock
   *  totals summed across "Load more" pages, with how many posts they scored.
   *  Reset by a new search; null until the first batch lands. */
  const [scoring, setScoring] = useState<{ elapsedSec: number; scored: number } | null>(null);
  const [scoringPending, setScoringPending] = useState(false);
  const [quota, setQuota] = useState<Quota | null>(initialQuota);
  const [showLoginModal, setShowLoginModal] = useState(initialGateOpen);
  const searchSeqRef = useRef(0);
  /** Scoring batches in flight for the current list — pages already on screen
   *  keep scoring while "Load more" appends the next one. */
  const scoringInFlightRef = useRef(0);
  // Composer mode (default) vs raw-syntax mode for power users.
  const [advanced, setAdvanced] = useState(false);
  const [rawQuery, setRawQuery] = useState(DEFAULT_RAW_QUERY);
  const [rawType, setRawType] = useState<SearchType>('Latest');
  /** The query the current result list belongs to — "Load more" replays it. */
  const lastSearchRef = useRef<{ query: string; type: SearchType }>({
    query: DEFAULT_RAW_QUERY,
    type: 'Latest',
  });
  // Product-URL mode: interface only — the server side is not built yet, so
  // submitting shows a heads-up instead of a request.
  const [productUrl, setProductUrl] = useState('');
  const [showProductHint, setShowProductHint] = useState(false);
  // Which of the two search modes the tab switch shows. "No product" is the
  // live capability, so it opens there.
  const [mode, setMode] = useState<SearchMode>('noProduct');
  // Advanced filters over the loaded results — collapsed until asked for.
  const [filters, setFilters] = useState<ResultFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Saved leads (线索库): one optimistic toggle for every board.
  const saved = useSavedLeads(savedHandles);
  // The board table (shared with /history and /leads) owns the sorting: score
  // high → low by default, toggled in the column headers. It is derived from
  // `posts`, so the list re-ranks the moment scores land, and "Load more"
  // posts join unscored (sinking to the end) until their score arrives.
  const allRows = useMemo(() => posts.map(postToRow), [posts]);
  const activeFilterCount = countActiveFilters(filters);
  const rows = useMemo(
    () =>
      activeFilterCount === 0
        ? allRows
        : applyResultFilters(allRows, filters, saved.savedHandles),
    [allRows, filters, activeFilterCount, saved.savedHandles]
  );

  const setFilter = <K extends keyof ResultFilters>(key: K, value: ResultFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  // Results render immediately; scores stream in asynchronously per batch,
  // each post carrying its OWN model latency (per-item timing server-side).
  // searchSeqRef guards against stale responses when a new search starts.
  async function scoreBatch(seq: number, batch: XPost[], runId: string | null) {
    if (batch.length === 0) return;
    scoringInFlightRef.current += 1;
    setScoringPending(true);
    try {
      const response = await fetch('/api/leads/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: batch.map((post) => post.text), perItem: true }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        scores?: number[];
        timesSec?: number[];
        elapsedSec?: number;
      };
      if (searchSeqRef.current !== seq) return; // a newer search superseded this batch
      if (!Array.isArray(data.scores) || data.scores.length !== batch.length) return;
      const scoreById = new Map<string, { score: number; sec: number | undefined }>();
      batch.forEach((post, index) =>
        scoreById.set(post.id, {
          score: data.scores![index],
          sec: Array.isArray(data.timesSec) ? data.timesSec[index] : undefined,
        })
      );
      setPosts((current) =>
        current.map((post) => {
          const hit = scoreById.get(post.id);
          return hit
            ? { ...post, intentScore: hit.score, intentScoreSec: hit.sec }
            : post;
        })
      );
      // History: merge the model scores into the run this page was recorded
      // under (see /history). The run id comes from the SEARCH response, not
      // this one — carried per page, so each "Load more" page keeps its own.
      if (runId) {
        reportScores(runId, batch, data.scores, data.timesSec);
      }
      // The model scores one post at a time, so the batch's wall clock ÷ its
      // size is the honest per-post cost. The sidecar may omit the total —
      // then the per-post latencies it did report are summed instead.
      const batchSec =
        typeof data.elapsedSec === 'number'
          ? data.elapsedSec
          : Array.isArray(data.timesSec)
            ? data.timesSec.reduce((sum, sec) => sum + (typeof sec === 'number' ? sec : 0), 0)
            : null;
      if (batchSec !== null && Number.isFinite(batchSec)) {
        setScoring((current) => ({
          elapsedSec: (current?.elapsedSec ?? 0) + batchSec,
          scored: (current?.scored ?? 0) + batch.length,
        }));
      }
    } catch {
      // scoring is best-effort — never surface it as a search error
    } finally {
      if (searchSeqRef.current === seq) {
        scoringInFlightRef.current -= 1;
        if (scoringInFlightRef.current === 0) setScoringPending(false);
      }
    }
  }

  async function runSearch(append: boolean, cursor?: string) {
    const { query, type } = lastSearchRef.current;
    if (!query.trim() || (!append && loading) || loadingMore) return;
    if (append) {
      // "Load more" must NOT supersede the batches still scoring — dropping
      // their scores would sink those posts for good under a score sort.
      setLoadingMore(true);
    } else {
      // A new search does: results already scoring belong to the old list.
      searchSeqRef.current += 1;
      scoringInFlightRef.current = 0;
      setScoringPending(false);
      setScoring(null);
      setLoading(true);
    }
    setError(null);
    try {
      const params = new URLSearchParams({ query, searchType: type });
      if (cursor) params.set('cursor', cursor);
      const response = await fetch(`/api/leads/search?${params.toString()}`);
      const data = (await response.json()) as
        | { posts: XPost[]; nextCursor?: string; runId?: string; quota?: Quota }
        | { error: string; code?: string; quota?: Quota };
      if (!response.ok || 'error' in data) {
        if ('code' in data && data.code === 'login_required') {
          // Forced free-quota gate: the server refused the search, the modal
          // explains why and how to continue.
          if (data.quota) setQuota(data.quota);
          setShowLoginModal(true);
          return;
        }
        setError('error' in data ? data.error : `Search failed (HTTP ${response.status})`);
        return;
      }
      if (data.quota) setQuota(data.quota);
      const runId = data.runId ?? null;
      const fresh = data.posts;
      setPosts((current) => (append ? [...current, ...fresh] : fresh));
      setNextCursor(data.nextCursor);
      setHasSearched(true);
      void scoreBatch(searchSeqRef.current, fresh, runId);
    } catch {
      setError(t('requestFailed'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  /** Composer and advanced mode both land here; the run is recorded against
   *  this exact query, and "Load more" replays it via lastSearchRef. */
  function handleSearch(query: string, type: SearchType) {
    lastSearchRef.current = { query, type };
    void runSearch(false);
  }

  const anyOption = { label: t('filterAny'), value: 'any' };
  const minScoreOptions: SelectMenuOption<string>[] = [
    anyOption,
    { label: '50+', value: '50' },
    { label: '70+', value: '70' },
    { label: '80+', value: '80' },
    { label: '90+', value: '90' },
  ];
  const minFollowersOptions: SelectMenuOption<string>[] = [
    anyOption,
    { label: '100+', value: '100' },
    { label: '1k+', value: '1000' },
    { label: '10k+', value: '10000' },
  ];
  const maxAgeOptions: SelectMenuOption<string>[] = [
    anyOption,
    { label: t('filterWithin24h'), value: '24' },
    { label: t('filterWithin3d'), value: '72' },
    { label: t('filterWithin7d'), value: '168' },
  ];

  return (
    <div className="space-y-4">
      {/* two search modes behind ONE tab switch (the Aceternity Tabs recipe):
          the live phrase composer, and product-URL mining (interface only —
          the server side is not built yet) */}
      <Card className="p-4">
        {/* tabs on the left, the raw-syntax switch at the far end — the panel
            below stays as short as the width allows */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Tabs<SearchMode>
            ariaLabel={t('modeTabsLabel')}
            tabs={[
              { value: 'noProduct', label: t('noProductTitle') },
              { value: 'withProduct', label: t('withProductTitle') },
            ]}
            value={mode}
            onChange={setMode}
          />
          {mode === 'noProduct' && (
            <button
              type="button"
              onClick={() => setAdvanced((current) => !current)}
              className="text-sm text-text-subtle transition-colors hover:text-text"
            >
              {advanced ? t('standardMode') : t('advancedMode')}
            </button>
          )}
        </div>
        {mode === 'withProduct' ? (
          <div className="mt-3 space-y-3" role="tabpanel">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm leading-relaxed text-text-muted">{t('withProductHint')}</p>
              <Badge className="shrink-0 border-accent text-accent">{t('comingSoonBadge')}</Badge>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="product-url"
                  className="block text-sm font-medium text-text-subtle"
                >
                  {t('productUrlLabel')}
                </label>
                <input
                  id="product-url"
                  type="url"
                  value={productUrl}
                  onChange={(event) => {
                    setProductUrl(event.target.value);
                    setShowProductHint(false);
                  }}
                  placeholder={t('productUrlPlaceholder')}
                  className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-border-strong"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="sm:shrink-0 sm:w-auto"
                disabled={loading || productUrl.trim().length === 0}
                onClick={() => setShowProductHint(true)}
              >
                {loading ? t('searching') : t('search')}
              </Button>
            </div>
            {showProductHint && (
              <p className="text-sm leading-relaxed text-text-subtle">{t('comingSoonHint')}</p>
            )}
          </div>
        ) : (
          <div className="mt-3" role="tabpanel">
            {advanced ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSearch(rawQuery, rawType);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={rawQuery}
                  onChange={(event) => setRawQuery(event.target.value)}
                  placeholder={t('placeholder')}
                  className="min-w-[16rem] flex-1 rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm text-text placeholder:text-text-subtle focus:border-border-strong"
                />
                <Segmented
                  ariaLabel={t('ordering')}
                  value={rawType}
                  options={[
                    [t('sortLatest'), 'Latest'],
                    [t('sortTop'), 'Top'],
                  ]}
                  onChange={setRawType}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={loading || !rawQuery.trim()}
                >
                  {loading ? t('searching') : t('search')}
                </Button>
              </form>
            ) : (
              <SearchComposer onSearch={handleSearch} disabled={loading} />
            )}
          </div>
        )}
      </Card>

      {error && (
        <div className="rounded-md border border-border-strong bg-surface px-4 py-3 text-sm text-text">
          <span className="font-medium">{t('failedPrefix')}</span> {error}
        </div>
      )}

      {hasSearched && posts.length === 0 && !loading && !error && (
        <BoardEmpty>{t('empty')}</BoardEmpty>
      )}

      {posts.length > 0 && (
        <div className="space-y-3" aria-live="polite">
          {/* ONE status line: usage · scoring time (total, posts, per-post
              average) · filter effect · in-progress marker */}
          <StatusLine
            segments={[
              quota
                ? quota.limit
                  ? t('quotaUsageAnon', { used: quota.used, limit: quota.limit })
                  : t('quotaUsage', { used: quota.used })
                : null,
              scoring && scoring.scored > 0
                ? t('scoringStats', {
                    sec: scoring.elapsedSec.toFixed(4),
                    n: scoring.scored,
                    avg: (scoring.elapsedSec / scoring.scored).toFixed(4),
                  })
                : null,
              activeFilterCount > 0
                ? t('filtersSummary', { shown: rows.length, total: allRows.length })
                : null,
              scoringPending ? t('scoringInProgress') : null,
            ]}
          />
          {saved.failed && <BoardAlert>{board('leadActionFailed')}</BoardAlert>}

          {/* advanced filters over the LOADED results — collapsed until asked
              for; the badge counts the controls that are set */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="result-filters"
              onClick={() => setFiltersOpen((open) => !open)}
              className={cn(
                'rounded-md border px-3 py-1.5 text-sm transition-colors',
                filtersOpen || activeFilterCount > 0
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface text-text-muted hover:border-border-strong hover:text-text'
              )}
            >
              {t('filtersToggle')}
              {activeFilterCount > 0 && (
                <span className="ml-1.5 rounded-full bg-accent px-1.5 font-mono text-accent-fg">
                  {activeFilterCount}
                </span>
              )}
              <span aria-hidden="true" className="ml-1">
                {filtersOpen ? '▴' : '▾'}
              </span>
            </button>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => setFilters(NO_FILTERS)}
                className="text-sm text-text-subtle transition-colors hover:text-text"
              >
                {t('filtersClear')}
              </button>
            )}
          </div>

          {filtersOpen && (
            <div
              id="result-filters"
              className="space-y-4 rounded-md border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <SelectMenu
                  ariaLabel={t('filterMinScore')}
                  value={filters.minScore === null ? 'any' : String(filters.minScore * 100)}
                  options={minScoreOptions}
                  // options are percentages, scores are 0..1
                  onChange={(value) => setFilter('minScore', value === 'any' ? null : Number(value) / 100)}
                />
                <SelectMenu
                  ariaLabel={t('filterMinFollowers')}
                  value={filters.minFollowers === null ? 'any' : String(filters.minFollowers)}
                  options={minFollowersOptions}
                  onChange={(value) =>
                    setFilter('minFollowers', value === 'any' ? null : Number(value))
                  }
                />
                <SelectMenu
                  ariaLabel={t('filterMaxAge')}
                  value={filters.maxAgeHours === null ? 'any' : String(filters.maxAgeHours)}
                  options={maxAgeOptions}
                  onChange={(value) =>
                    setFilter('maxAgeHours', value === 'any' ? null : Number(value))
                  }
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <ToggleChip
                  pressed={filters.verifiedOnly}
                  onClick={() => setFilter('verifiedOnly', !filters.verifiedOnly)}
                >
                  {t('filterVerifiedOnly')}
                </ToggleChip>
                <ToggleChip
                  pressed={filters.onePerAuthor}
                  onClick={() => setFilter('onePerAuthor', !filters.onePerAuthor)}
                >
                  {t('filterOnePerAuthor')}
                </ToggleChip>
                <ToggleChip
                  pressed={filters.hideSaved}
                  onClick={() => setFilter('hideSaved', !filters.hideSaved)}
                >
                  {t('filterHideSaved')}
                </ToggleChip>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm text-text-subtle">
                  {t('filterInclude')}
                  <input
                    type="text"
                    value={filters.includeWords}
                    onChange={(event) => setFilter('includeWords', event.target.value)}
                    placeholder={t('filterIncludePlaceholder')}
                    className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-border-strong"
                  />
                </label>
                <label className="block text-sm text-text-subtle">
                  {t('filterExclude')}
                  <input
                    type="text"
                    value={filters.excludeWords}
                    onChange={(event) => setFilter('excludeWords', event.target.value)}
                    placeholder={t('filterExcludePlaceholder')}
                    className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-border-strong"
                  />
                </label>
              </div>
              <p className="text-sm text-text-subtle">{t('filtersNote')}</p>
            </div>
          )}

          {rows.length === 0 ? (
            <BoardEmpty>{t('filtersEmpty')}</BoardEmpty>
          ) : (
            /* the board every view shares — sorting lives in its headers, the
               star saves the author to the lead list */
            <LeadTable
              ariaLabel={t('resultTableLabel')}
              rows={rows}
              savedHandles={saved.savedHandles}
              onToggleSaved={(row) =>
                void saved.toggle(leadSnapshot(row, lastSearchRef.current.query))
              }
              locale={locale}
            />
          )}
        </div>
      )}

      {hasSearched && nextCursor && (
        <div className="pt-1">
          <Button
            variant="secondary"
            disabled={loadingMore}
            onClick={() => void runSearch(true, nextCursor)}
          >
            {loadingMore ? t('loadingMore') : t('loadMore')}
          </Button>
        </div>
      )}

      <LoginRequiredModal
        open={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        used={quota?.used ?? 0}
        enabledProviders={enabledProviders}
      />
    </div>
  );
}
