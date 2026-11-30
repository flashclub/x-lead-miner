import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerVar } from '@/lib/server-env';
import { XApiClient, XApiError, type XApiErrorKind, type XPost } from '@/lib/x-api';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({
  handle: z.string().min(1).max(60).regex(/^[A-Za-z0-9_]+$/),
  cursor: z.string().max(2000).optional(),
});

/**
 * GET /api/leads/timeline?handle=…&cursor=…
 *
 * Person-level view for the lead list (线索库): the account's profile plus
 * its own recent tweets, so the user can analyse a target customer before
 * reaching out. Paid: 12 credits (≈$0.00012) per returned post + 12 for the
 * profile — a first expand costs ≈$0.003. Two cost controls:
 * - 10-minute in-memory cache per handle (per Worker isolate, the same
 *   pattern as the landing pipeline) — re-expanding within the TTL is free.
 * - Per-IP rate limit, like the search route.
 * The client scores the returned texts LOCALLY (free) for intent signals.
 */
const TIMELINE_TTL_MS = 10 * 60 * 1000;
const TIMELINE_CACHE_MAX = 200;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;

interface CachedPerson {
  at: number;
  profile: {
    handle: string;
    name: string | null;
    followers: number | null;
    verified: boolean;
    bio: string | null;
    createdAtIso: string | null;
  };
  posts: XPost[];
  nextCursor: string | undefined;
}

const cache = new Map<string, CachedPerson>();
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

export async function GET(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (rateLimited(ip)) {
    return NextResponse.json(
      { error: 'Rate limited — this public demo allows 30 profile fetches per hour.' },
      { status: 429 }
    );
  }

  const url = new URL(request.url);
  const parsed = paramsSchema.safeParse({
    handle: url.searchParams.get('handle') ?? undefined,
    cursor: url.searchParams.get('cursor') ?? undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ?? 'Invalid request' }, { status: 400 });
  }
  const handle = parsed.data.handle;
  const cursor = parsed.data.cursor;

  // Page-1 responses come from the cache when fresh; cursor pages always hit
  // the provider (they chain off the cursor the cached page handed out).
  const cached = !cursor && cache.get(handle);
  if (cached && Date.now() - cached.at < TIMELINE_TTL_MS) {
    return NextResponse.json({
      profile: cached.profile,
      posts: cached.posts,
      nextCursor: cached.nextCursor ?? null,
      cached: true,
    });
  }

  const apiKey = await getServerVar('AIAPIKEY_KEY');
  if (!apiKey) {
    return NextResponse.json(
      { error: 'AIAPIKEY_KEY is not configured on the server' },
      { status: 500 }
    );
  }

  const client = new XApiClient({ apiKey });
  try {
    // Profile only on page 1 — cursor pages already have the header context.
    const [page, profile] = await Promise.all([
      client.timeline(handle, cursor),
      cursor ? Promise.resolve(null) : client.profile(handle).catch(() => null),
    ]);
    const person: CachedPerson['profile'] = profile
      ? {
          handle: profile.handle,
          name: profile.name ?? null,
          followers: profile.followers ?? null,
          verified: profile.verified === true,
          bio: profile.description ?? null,
          createdAtIso: profile.createdAtIso ?? null,
        }
      : { handle, name: null, followers: null, verified: false, bio: null, createdAtIso: null };

    if (!cursor) {
      cache.set(handle, { at: Date.now(), profile: person, posts: page.posts, nextCursor: page.nextCursor });
      if (cache.size > TIMELINE_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
    }

    return NextResponse.json({
      profile: person,
      posts: page.posts,
      nextCursor: page.nextCursor ?? null,
      cached: false,
    });
  } catch (error) {
    if (error instanceof XApiError) {
      const messages: Record<XApiErrorKind, string> = {
        rate_limited: 'X data provider quota exhausted — try again later',
        network: 'Could not reach the X data provider',
        upstream: 'X data provider returned an error',
        schema: 'X data provider response changed — x-api.ts needs a re-verify',
      };
      const status = error.kind === 'rate_limited' ? 429 : error.kind === 'network' ? 504 : 502;
      return NextResponse.json({ error: messages[error.kind] }, { status });
    }
    throw error;
  }
}
