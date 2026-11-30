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
 * Operator-side quota notes live HERE, not in anything users see: the X data
 * provider bills per returned result and score_text runs on Workers AI —
 * that is the site owner's cost, and no UI or tool description exposes it.
 */

const SERVER_INFO = { name: 'x-lead-miner', version: '0.1.0' } as const;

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
        'since:YYYY-MM-DD, from:, min_faves:) and scores every returned post with the ' +
        'buying-intent model, so results arrive ranked already.',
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

      // Score locally — the X search itself carries no intent scores (the web
      // UI runs this as a second call). Best-effort: on model failure the
      // posts still come back, just unscored.
      const scored = await scoreTexts(
        page.posts.map((post) => post.text.slice(0, 8000)),
        { perItem: true }
      );
      const posts = page.posts.map((post, index) => ({
        ...post,
        intentScore: scored?.scores[index],
        intentScoreSec: scored?.timesSec?.[index],
      }));
      const ranked = [...posts]
        .map((post, index) => ({ post, index }))
        .sort(
          (a, b) =>
            (b.post.intentScore ?? -1) - (a.post.intentScore ?? -1) || a.index - b.index
        )
        .map((entry) => entry.post);

      const lines = ranked.map(
        (post) =>
          `${post.intentScore !== undefined ? (post.intentScore * 100).toFixed(0).padStart(3) : '  –'}` +
          ` | @${post.author.handle} | ${post.text.replace(/\s+/g, ' ').slice(0, 160)} | ${post.url}`
      );
      const header =
        `${posts.length} posts, ranked by buying-intent score (score · author · text · url)` +
        `${scored ? '' : ' — scoring unavailable this call'}` +
        `${page.nextCursor ? ' · more pages available via cursor' : ' · last page'}`;
      return {
        content: [
          { type: 'text', text: [header, ...lines].join('\n') },
          {
            type: 'text',
            text: JSON.stringify(
              {
                posts: ranked.map((post) => ({
                  ...postToToolJson(post),
                  intentScore: post.intentScore ?? null,
                  intentLatencySec: post.intentScoreSec ?? null,
                })),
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
        'Score 1–100 texts for buying intent with the local model. Returns a score ' +
        '0..1 per text plus the model latency. Use it to rank arbitrary text — e.g. ' +
        'draft replies, bios, or posts found elsewhere.',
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
        'intent scores, newest first.',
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
