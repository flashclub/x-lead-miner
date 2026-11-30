import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerVar } from '@/lib/server-env';
import { XApiClient, XApiError, type XApiErrorKind, type XPost } from '@/lib/x-api';
import {
  ANON_COOKIE,
  ANON_COOKIE_MAX_AGE,
  FREE_POST_LIMIT,
  recordSearch,
  resolveUserIdentityForRequest,
  type RecordedPost,
} from '@/lib/user';

const searchParamsSchema = z.object({
  query: z.string().min(1, 'query is required').max(500, 'query too long (max 500 chars)'),
  searchType: z.enum(['Top', 'Latest']).default('Latest'),
  cursor: z.string().max(2000).optional(),
});

/**
 * GET /api/leads/search?query=...&searchType=Latest|Top&cursor=...
 * Server-side proxy so AIAPIKEY_KEY never reaches the browser.
 * Returns the normalized SearchPage from lib/x-api.ts.
 *
 * Identity + quota: anonymous visitors may collect up to FREE_POST_LIMIT
 * scored posts; beyond that the route answers 403 `login_required` and the
 * browser opens the sign-in modal. Logged-in users are not capped (billing
 * comes later). Every response carries `quota` so the UI can show usage.
 */
// Public demo: simple in-memory per-IP limiter protects the paid X data
// quota (20 searches / hour / IP — enough for portfolio evaluation).
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now > entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
}

/** Compact snapshot stored with a search run. Scores are NOT known here —
 *  they stream in asynchronously and are merged via /api/history/scores.
 *  The author's reach and the post's engagement ride along so the history
 *  board shows the same columns as the search results. */
function serializePost(post: XPost): RecordedPost {
  return {
    id: post.id,
    handle: post.author.handle,
    name: post.author.name,
    text: post.text.replace(/\s+/g, ' ').slice(0, 400),
    score: null,
    sec: null,
    url: post.url,
    createdAtIso: post.createdAtIso,
    verified: post.author.verified === true,
    followers: post.author.followers,
    favorites: post.metrics.favorites,
    replies: post.metrics.replies,
    views: post.metrics.views,
  };
}

/** Set the anon id cookie on a response (refreshes on every hit; a first-time
 *  direct-API caller gets the id their data was recorded under). */
function withAnonCookie(response: NextResponse, anonId: string): NextResponse {
  response.cookies.set(ANON_COOKIE, anonId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ANON_COOKIE_MAX_AGE,
  });
  return response;
}

export async function GET(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (rateLimited(ip)) {
    return NextResponse.json(
      { error: 'Rate limited — this public demo allows 20 searches per hour. Run your own instance: github.com/flashclub/x-lead-miner' },
      { status: 429 }
    );
  }

  const url = new URL(request.url);
  const parsed = searchParamsSchema.safeParse({
    query: url.searchParams.get('query') ?? undefined,
    searchType: url.searchParams.get('searchType') ?? undefined,
    cursor: url.searchParams.get('cursor') ?? undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ?? 'Invalid request' }, { status: 400 });
  }

  const apiKey = await getServerVar('AIAPIKEY_KEY');
  if (!apiKey) {
    return NextResponse.json(
      { error: 'AIAPIKEY_KEY is not configured on the server' },
      { status: 500 }
    );
  }

  const identity = await resolveUserIdentityForRequest(request);
  const quota = {
    used: identity.user.scoredCount,
    limit: identity.loggedIn ? null : FREE_POST_LIMIT,
    loggedIn: identity.loggedIn,
  };

  if (!identity.loggedIn && identity.user.scoredCount >= FREE_POST_LIMIT) {
    // Forced gate: the browser opens the sign-in modal on `login_required`.
    const response = NextResponse.json(
      {
        error: `Free quota reached (${FREE_POST_LIMIT} posts) — sign in to keep mining.`,
        code: 'login_required',
        quota,
      },
      { status: 403 }
    );
    return withAnonCookie(response, identity.anonId);
  }

  const client = new XApiClient({ apiKey });
  try {
    const page = await client.search(parsed.data.query, {
      searchType: parsed.data.searchType,
      cursor: parsed.data.cursor,
    });
    if (page.posts.length === 0) {
      const response = NextResponse.json({
        posts: [],
        nextCursor: page.nextCursor,
        prevCursor: page.prevCursor,
        quota,
      });
      return withAnonCookie(response, identity.anonId);
    }

    // History: mirror the run behind the resolved identity (see src/lib/user.ts).
    // Recording must never break the search response, and the model scores are
    // NOT known yet — they stream in after this returns and get merged into the
    // stored run via /api/history/scores (the client reports them with runId).
    let runId: string | undefined;
    try {
      const run = await recordSearch(
        identity.user,
        parsed.data.query,
        parsed.data.searchType,
        page.posts.map(serializePost)
      );
      runId = run.id;
    } catch (error) {
      console.warn(
        '[search] history recording failed:',
        error instanceof Error ? error.message : error
      );
    }

    // Intent scoring is async — results render immediately, then the client
    // scores each batch via /api/leads/score (see lead-search.tsx).
    const response = NextResponse.json({
      posts: page.posts,
      nextCursor: page.nextCursor,
      prevCursor: page.prevCursor,
      runId,
      quota,
    });
    return withAnonCookie(response, identity.anonId);
  } catch (error) {
    if (error instanceof XApiError) {
      const messages: Record<XApiErrorKind, string> = {
        rate_limited: 'X data provider rate limit hit — wait a minute and try again',
        network: 'Could not reach the X data provider',
        upstream: 'X data provider returned an error',
        schema: 'X data provider response changed — x-api.ts needs a re-verify (pnpm x:smoke)',
      };
      const status = error.kind === 'rate_limited' ? 429 : error.kind === 'network' ? 504 : 502;
      return NextResponse.json({ error: messages[error.kind], kind: error.kind }, { status });
    }
    throw error;
  }
}
