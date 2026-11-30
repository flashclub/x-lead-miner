import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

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
        <p className="mt-2 text-sm leading-relaxed text-text-muted">{t('connectBody')}</p>
        <pre className="mt-3 overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-sm text-text">
          <code>{'claude mcp add --transport http x-lead-miner \\\n  http://localhost:3019/api/mcp'}</code>
        </pre>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">{t('connectRemoteNote')}</p>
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
