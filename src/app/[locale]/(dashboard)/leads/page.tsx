import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LeadsView, type Lead } from '@/components/leads-view';
import { listLeads } from '@/lib/leads';
import { readUserIdentity } from '@/lib/user';

export const dynamic = 'force-dynamic';

/**
 * The visitor's saved leads ("线索库"): every X user they starred in the
 * search results, one row per handle. Server component reads the rows; the
 * sorting / removal interactivity lives in LeadsView. A first-time visitor
 * (no identity yet) or a DB hiccup degrades to the empty state — never a 500.
 */
export default async function LeadsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('leads');

  let leads: Lead[] = [];
  try {
    const identity = await readUserIdentity();
    if (identity) {
      // sqlite datetimes are UTC without a zone suffix — tag them before Date().
      const toIso = (value: string) => `${value.replace(' ', 'T')}Z`;
      leads = (await listLeads(identity.user.id)).map((row) => ({
        handle: row.handle,
        name: row.name,
        followers: row.followers,
        verified: row.verified === 1,
        postId: row.postId,
        postText: row.postText,
        postUrl: row.postUrl,
        postCreatedAtIso: row.postCreatedAtIso,
        score: row.score,
        sourceQuery: row.sourceQuery,
        savedAtIso: toIso(row.createdAt),
      }));
    }
  } catch (error) {
    console.warn('[leads] read failed:', error instanceof Error ? error.message : error);
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">{t('title')}</h1>
      <p className="mt-2 text-text-muted">{t('subtitle')}</p>
      <div className="mt-6">
        <LeadsView leads={leads} locale={locale} />
      </div>
    </div>
  );
}
