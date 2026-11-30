import { getTranslations, setRequestLocale } from 'next-intl/server';
import { enabledProviders } from '@/auth';
import { FREE_POST_LIMIT, readUserIdentity } from '@/lib/user';
import { listSavedHandles } from '@/lib/leads';
import { LeadSearch } from '@/components/lead-search';

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('leadSearch');

  // Proactive gate: an anonymous visitor already over the free quota sees the
  // sign-in modal the moment the page opens, not only on a failed search.
  let initialQuota: { used: number; limit: number | null; loggedIn: boolean } | null = null;
  let initialGateOpen = false;
  let identity: Awaited<ReturnType<typeof readUserIdentity>> = null;
  try {
    identity = await readUserIdentity();
    if (identity) {
      initialQuota = {
        used: identity.user.scoredCount,
        limit: identity.loggedIn ? null : FREE_POST_LIMIT,
        loggedIn: identity.loggedIn,
      };
      initialGateOpen = !identity.loggedIn && identity.user.scoredCount >= FREE_POST_LIMIT;
    }
  } catch (error) {
    console.warn(
      '[dashboard] quota precheck failed:',
      error instanceof Error ? error.message : error
    );
  }

  // Saved leads: the results table shows ★ on authors already in the lead
  // list. A read failure must not break the page — the stars just start empty.
  let savedHandles: string[] = [];
  try {
    if (identity) savedHandles = await listSavedHandles(identity.user.id);
  } catch (error) {
    console.warn(
      '[dashboard] saved leads precheck failed:',
      error instanceof Error ? error.message : error
    );
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">{t('title')}</h1>
      <p className="mt-2 text-text-muted">{t('subtitle')}</p>
      <div className="mt-6">
        <LeadSearch
          initialQuota={initialQuota}
          initialGateOpen={initialGateOpen}
          enabledProviders={enabledProviders}
          savedHandles={savedHandles}
        />
      </div>
    </div>
  );
}
