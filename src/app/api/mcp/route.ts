import { POST as mcpPost, GET as mcpGet, DELETE as mcpDelete } from '@/lib/mcp-server';

/**
 * MCP endpoint — Model Context Protocol over streamable HTTP (stateless).
 *
 * Config in an MCP client (e.g. Claude Code):
 *   claude mcp add --transport http x-lead-miner http://localhost:3019/api/mcp
 *
 * Auth: none for now (deliberate). See src/lib/mcp-server.ts for the tool
 * list, their costs and the auth TODO.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const POST = mcpPost;
export const GET = mcpGet;
export const DELETE = mcpDelete;
