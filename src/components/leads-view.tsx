'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BoardAlert, BoardEmpty, StatusLine } from '@/components/board-ui';
import { LeadTable } from '@/components/lead-table';
import { PersonDrawer } from '@/components/person-drawer';
import { inlineLinkClass } from '@/components/ui/text-link';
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

/**
 * The lead list ("线索库") on the shared board table — person-centric:
 * clicking a row opens that person's dossier in a master-detail drawer
 * (profile + recent tweets + local intent scores), so the list stays put
 * while the user analyses a target customer. ★ = saved; unstar removes,
 * with undo. Sorting lives in the table headers.
 */
export function LeadsView({ leads, locale }: { leads: Lead[]; locale: string }) {
  const t = useTranslations('leads');
  const board = useTranslations('board');

  // Server truth flows in via props; removals / undos mutate this local copy.
  const [allLeads, setAllLeads] = useState(leads);
  useEffect(() => setAllLeads(leads), [leads]);
  const saved = useSavedLeads(leads.map((lead) => lead.handle));
  const [removed, setRemoved] = useState<Lead | null>(null);
  const [openHandle, setOpenHandle] = useState<string | null>(null);

  const rows = useMemo(() => allLeads.map(toRow), [allLeads]);
  const byHandle = useMemo(() => new Map(allLeads.map((lead) => [lead.handle, lead])), [allLeads]);
  const savedHandles = useMemo(() => new Set(allLeads.map((lead) => lead.handle)), [allLeads]);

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

  /** Under the tweet: where the lead came from, and when it was saved. */
  function rowNote(row: BoardRow) {
    const lead = byHandle.get(row.handle);
    if (!lead) return null;
    const parts = [lead.sourceQuery, board('savedAt', { date: new Date(lead.savedAtIso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' }) })].filter(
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
            <button type="button" onClick={() => void undo()} className={inlineLinkClass}>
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
          onOpenPerson={(row) => setOpenHandle(row.handle)}
          rowNote={rowNote}
          locale={locale}
        />
      )}

      {openHandle && <PersonDrawer handle={openHandle} onClose={() => setOpenHandle(null)} />}
    </div>
  );
}
