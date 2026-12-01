'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { CodeBlock } from '@/components/ui/code-block';
import { CopyButton } from '@/components/ui/copy-button';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { TextLink } from '@/components/ui/text-link';
/**
 * Per-agent, step-by-step connect + usage guide for the MCP endpoint
 * (/mcp page). Client component because the agent switch is interactive.
 * Steps mirror each agent's OFFICIAL docs (verified 2026-11-30):
 * - Claude Code: `claude mcp add --transport http …`, `.mcp.json` auto-discovery
 * - Claude web / desktop: Settings → Connectors → custom connector
 * - pi (badlogic/pi-mono ≥0.99): `pi mcp add <name> --url …` (built-in MCP,
 *   streamable HTTP), `pi mcp list` to verify; the pi-mcp-adapter also reads
 *   the repo's .mcp.json as-is
 */
export function McpGuide({ url }: { url: string }) {
  const t = useTranslations('mcp');
  const [agent, setAgent] = useState<'cc' | 'web' | 'pi' | 'others'>('cc');

  const agents: TabItem<'cc' | 'web' | 'pi' | 'others'>[] = [
    { value: 'cc', label: t('guideCc') },
    { value: 'web', label: t('guideClaudeWeb') },
    { value: 'pi', label: t('guidePi') },
    { value: 'others', label: t('guideOthers') },
  ];

  return (
    <>
      <Card className="p-5">
        <h2 className="font-display text-lg font-semibold">{t('connectTitle')}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* a real link (opens the endpoint in a new tab) in the ONE inline
              link style, with copy right next to it */}
          <TextLink href={url} className="min-w-0 break-all">
            {url}
          </TextLink>
          <CopyButton value={url} withText />
        </div>
        <div className="mt-4">
          <Tabs ariaLabel={t('guideTabsLabel')} tabs={agents} value={agent} onChange={setAgent} />
        </div>
        <div className="mt-4" role="tabpanel">
          {agent === 'cc' && (
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-text-muted">
              <li>{t('ccStep1')}</li>
              <li>
                {t('ccStep2')}
                <CodeBlock code={`claude mcp add --transport http x-lead-miner ${url}`} />
              </li>
              <li>
                {t('ccStep3')}
                <CodeBlock code="claude mcp list" />
              </li>
              <li>{t('ccStep4')}</li>
            </ol>
          )}
          {agent === 'web' && (
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-text-muted">
              <li>{t('webStep1')}</li>
              <li>{t('webStep2')}</li>
              <li>{t('webStep3')}</li>
            </ol>
          )}
          {agent === 'pi' && (
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-text-muted">
              <li>
                {t('piStep1')}
                <CodeBlock code={`pi mcp add x-lead-miner --url ${url}`} />
              </li>
              <li>
                {t('piStep2')}
                <CodeBlock code="pi mcp list" />
              </li>
              <li>{t('piStep3')}</li>
              <li>
                {t('piAdapterNote')}
                <CodeBlock
                  code={JSON.stringify({ mcpServers: { 'x-lead-miner': { url } } }, null, 2)}
                  ariaLabel={t('piFileNote')}
                />
                <p className="mt-1 text-sm text-text-subtle">{t('piFileNote')}</p>
              </li>
            </ol>
          )}
          {agent === 'others' && (
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-text-muted">
              <li>{t('othersStep1')}</li>
              <li>{t('othersStep2')}</li>
            </ol>
          )}
        </div>
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-lg font-semibold">{t('tryTitle')}</h2>
        <ul className="mt-3 space-y-3">
          <li className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-sm font-medium text-accent">search_leads</p>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">{t('trySearch')}</p>
            </div>
            <CopyButton value={t('trySearch')} className="mt-1" withText />
          </li>
          <li className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-sm font-medium text-accent">score_text</p>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">{t('tryScore')}</p>
            </div>
            <CopyButton value={t('tryScore')} className="mt-1" withText />
          </li>
          <li className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-sm font-medium text-accent">get_history</p>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">{t('tryHistory')}</p>
            </div>
            <CopyButton value={t('tryHistory')} className="mt-1" withText />
          </li>
        </ul>
        <p className="mt-3 text-sm text-text-subtle">{t('tryLocaleNote')}</p>
      </Card>
    </>
  );
}
