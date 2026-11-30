import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

/** The public MCP endpoint — also in .mcp.json at the repo root, which
 *  Claude Code auto-discovers (zero commands for anyone working in the repo). */
const MCP_URL = 'https://x-lead-miner.ideaguard.dev/api/mcp';

/**
 * MCP module — LIVE. The Model Context Protocol server is implemented at
 * /api/mcp (streamable HTTP, stateless, no auth yet — see
 * src/lib/mcp-server.ts). This page documents how to connect and what the
 * tools cost.
 */
export default async function McpPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('mcp');

  const tools = [
    { name: 'search_leads', desc: t('toolSearchDesc'), cost: t('toolSearchCost') },
    { name: 'score_text', desc: t('toolScoreDesc'), cost: t('toolScoreCost') },
    { name: 'get_history', desc: t('toolHistoryDesc'), cost: t('toolHistoryCost') },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight">{t('title')}</h1>
        <Badge className="border-accent text-accent">{t('liveBadge')}</Badge>
      </div>
      <p className="mt-2 max-w-3xl text-text-muted">{t('subtitle')}</p>

      <Card className="mt-6 p-5">
        <h2 className="font-display text-lg font-semibold">{t('connectTitle')}</h2>
        <p className="mt-2 text-sm text-text-muted">{t('connectIntro')}</p>
        <p className="mt-3 font-mono text-sm font-medium text-accent">{MCP_URL}</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-text-muted">
          <li>{t('connectRepo')}</li>
          <li>{t('connectConnector')}</li>
          <li>
            {t('connectManual')}
            <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-sm text-text">
              <code>{`claude mcp add --transport http x-lead-miner ${MCP_URL}`}</code>
            </pre>
          </li>
        </ol>
        <p className="mt-3 text-sm text-text-subtle">{t('connectLocalNote')}</p>
      </Card>

      <h2 className="mt-8 font-display text-lg font-semibold">{t('toolsTitle')}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {tools.map((tool) => (
          <Card key={tool.name}>
            <p className="font-mono text-sm font-medium text-accent">{tool.name}</p>
            <p className="mt-2 text-sm leading-relaxed text-text-muted">{tool.desc}</p>
            <p className="mt-2 font-mono text-sm text-text-subtle">{tool.cost}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <h2 className="font-display text-lg font-semibold">{t('authTitle')}</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">{t('authBody')}</p>
      </Card>
    </div>
  );
}
