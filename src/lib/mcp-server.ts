import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { getServerVar } from './server-env';
import { scoreTexts } from './intent';
import { XApiClient, type XPost } from './x-api';

/**
 * The MCP server (Model Context Protocol) — tools for AI clients such as
 * Claude Code. Transport is the SDK's Web-Standard streamable HTTP
 * (spec 2025-03-26+), which runs on Cloudflare Workers as-is.
 *
 * Auth: deliberately NONE for now (user decision) — the tools act as the
 * visitor's own account would, minus get_history: reads need an identity,
 * which this no-auth transport cannot resolve, so that tool answers with an
 * explanatory error. When the token scheme lands, import `listRuns` from
 * './user' and map each RunRow to { id, query, searchType, postCount,
 * capturedAtIso (createdAt with ' ' → 'T' + 'Z'), posts (results JSON parsed) }.
 *
 * Stateless per request: the SDK requires a fresh McpServer + transport per
 * connection, and Workers gives us a fresh request per call anyway. Tool
 * registration is trivial arithmetic; each request rebuilds the server.
 *
 * Costs to know before calling (NOT a payment system — nobody is charged;
 * these labels only warn how much of the SITE'S OWN X data quota a call
 * consumes, since the data provider bills per result):
 * - search_leads consumes ~12 credits (≈$0.00012) of the site's X data
 *   quota per returned post; a 20-post page ≈ $0.0024.
 * - score_text runs the LOCAL Workers AI model — no data quota at all.
 */

const SERVER_INFO = { name: 'x-lead-miner', version: '0.1.0' } as const;

const SEARCH_PAGE_SIZE = 20;

/** Compact a post for the tool result — texts stay whole (agents need them),
 *  the rest is what the search UI shows. */
function postToToolJson(post: XPost) {
  return {
    id: post.id,
    url: post.url,
    text: post.text,
    author: {
      handle: post.author.handle,
      name: post.author.name ?? null,
      followers: post.author.followers ?? null,
      verified: post.author.verified === true,
    },
    postedAtIso: post.createdAtIso ?? null,
    engagement: {
      favorites: post.metrics.favorites ?? null,
      replies: post.metrics.replies ?? null,
      views: post.metrics.views ?? null,
    },
  };
}

/** Build a server with all tools registered. Fresh instance per request —
 *  the SDK binds one connection per server. */
async function createServer(): Promise<McpServer> {
  const server = new McpServer(SERVER_INFO);

  server.registerTool(
    'search_leads',
    {
      title: 'Lead search',
      description:
        'Search public X (Twitter) posts for buying intent. Runs a real X search ' +
        '(advanced operators pass through: exact "phrases", lang:en, -filter:replies, ' +
        'since:YYYY-MM-DD, from:, min_faves:) and scores every post with a local ' +
        'buying-intent model. Consumes the site\u2019s own X data quota: ~12 credits ' +
        '(≈$0.00012) per returned post — a 20-post page ≈ $0.0024. Nothing is ' +
        'charged to the caller; failed or empty searches consume nothing.',
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(500)
          .describe('X advanced-search query, e.g. "anyone recommend" CRM lang:en'),
        searchType: z
          .enum(['Latest', 'Top'])
          .optional()
          .describe('Latest (default, freshest first) or Top (most relevant)'),
        cursor: z.string().max(2000).optional().describe('nextCursor from a previous call for the next page'),
      },
    },
    async ({ query, searchType, cursor }) => {
      const apiKey = await getServerVar('AIAPIKEY_KEY');
      if (!apiKey) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'Server not configured: AIAPIKEY_KEY is missing.' }],
        };
      }
      const client = new XApiClient({ apiKey });
      const page = await client.search(query, { searchType: searchType ?? 'Latest', cursor });
      const lines = page.posts.map(
        (post) =>
          `${post.intentScore !== undefined ? (post.intentScore * 100).toFixed(0).padStart(3) : ' –'}` +
          ` | @${post.author.handle} | ${post.text.replace(/\s+/g, ' ').slice(0, 160)} | ${post.url}`
      );
      const header =
        `${page.posts.length} posts (provider page size ${SEARCH_PAGE_SIZE})` +
        `${page.nextCursor ? ' — more pages available via cursor' : ' — last page'}`;
      return {
        content: [
          { type: 'text', text: [header, ...lines].join('\n') },
          {
            type: 'text',
            text: JSON.stringify(
              {
                posts: page.posts.map(postToToolJson),
                nextCursor: page.nextCursor ?? null,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    'score_text',
    {
      title: 'Score text',
      description:
        'Score 1–100 texts for buying intent with the LOCAL model (free, no X data ' +
        'involved). Returns a score 0..1 per text plus the model latency. Use it to ' +
        'rank arbitrary post texts — e.g. ones you found via search_leads or elsewhere.',
      inputSchema: {
        texts: z
          .array(z.string().min(1).max(8000))
          .min(1)
          .max(100)
          .describe('The texts to score, in order'),
      },
    },
    async ({ texts }) => {
      const result = await scoreTexts(texts, { perItem: true });
      if (!result) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Scoring backend unavailable — scores omitted. Try again shortly.',
            },
          ],
        };
      }
      const scores = texts.map((text, index) => ({
        text: text.length > 80 ? `${text.slice(0, 77)}…` : text,
        score: result.scores[index],
        latencySec: result.timesSec?.[index] ?? null,
      }));
      return {
        content: [
          { type: 'text', text: JSON.stringify({ scores }, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    'get_history',
    {
      title: 'Search history',
      description:
        'List the visitor\u2019s recorded X searches with their captured posts and ' +
        'intent scores (newest first). Reads the site\u2019s own database — free.',
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe('How many runs to return (default 10)'),
      },
    },
    async ({ limit }) => {
      // No auth yet (user decision): without an identity there is no "the
      // visitor", so the honest answer is an explanation, not empty data.
      void limit;
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'get_history needs an authenticated identity, which the MCP ' +
              'endpoint does not have yet (no auth on this transport by design). ' +
              'Use search_leads and score_text meanwhile.',
          },
        ],
      };
    }
  );

  return server;
}

/** POST /api/mcp — the streamable-HTTP endpoint. Stateless: every request
 *  gets a fresh server + transport (the SDK's documented Workers pattern),
 *  JSON responses (agents poll nothing). */
export async function POST(request: Request) {
  const server = await createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless — no Mcp-Session-Id to track
    enableJsonResponse: true,
  });
  await server.connect(transport);
  // The transport handles every protocol rule (Accept validation, JSON-RPC
  // errors, batching) and always returns a Response.
  return transport.handleRequest(request);
}

/** The streamable spec lets clients open a server→client stream; with no
 *  server-initiated messages to push, the answer is simply "not supported". */
export async function GET() {
  return Response.json(
    {
      jsonrpc: '2.0',
      error: { code: -32000, message: 'SSE streaming not supported: stateless server' },
      id: null,
    },
    { status: 405 }
  );
}

/** DELETE would end a session; there are no sessions to end. */
export async function DELETE() {
  return Response.json(
    {
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Stateless server: nothing to terminate' },
      id: null,
    },
    { status: 405 }
  );
}
