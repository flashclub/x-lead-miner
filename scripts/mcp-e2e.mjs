// End-to-end: the OFFICIAL SDK client connects to the local dev server over
// real HTTP — exactly what Claude Code / other agents will do.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MCP_URL = process.env.MCP_URL ?? 'http://localhost:3019/api/mcp';
const client = new Client({ name: 'e2e-probe', version: '0.0.1' });
const transport = new StreamableHTTPClientTransport(new URL(MCP_URL));
await client.connect(transport);
console.log('connected; server info:', JSON.stringify(client.getServerVersion()));

const tools = await client.listTools();
console.log('tools:', tools.tools.map((t) => t.name).join(', '));
const score = tools.tools.find((t) => t.name === 'score_text');
console.log('score_text schema:', JSON.stringify(score.inputSchema).slice(0, 160), '...');

// 1) score_text — free, exercises the real Workers-AI/sidecar path
const t0 = Date.now();
const scored = await client.callTool({ name: 'score_text', arguments: { texts: ['Can anyone recommend a CRM for a small team?', 'lol follow back pls'] } });
console.log(`score_text (${Date.now() - t0}ms):`, scored.content[0].text.slice(0, 300));

// 2) get_history — expected to answer with the explanatory error
const history = await client.callTool({ name: 'get_history', arguments: {} });
console.log('get_history isError:', history.isError === true, '|', history.content[0].text.slice(0, 120));

// 3) search_leads — PAID. Only run when MCP_E2E_SEARCH=1
if (process.env.MCP_E2E_SEARCH === '1') {
  const search = await client.callTool({ name: 'search_leads', arguments: { query: '"anyone recommend" lang:en', searchType: 'Latest' } });
  const first = search.content[0].text.split('\n').slice(0, 4).join(' ⏎ ');
  console.log('search_leads first lines:', first);
} else {
  console.log('search_leads: SKIPPED (set MCP_E2E_SEARCH=1 to spend ~$0.0024)');
}

await client.close();
console.log('E2E OK');
