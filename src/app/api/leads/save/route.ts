import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ANON_COOKIE,
  ANON_COOKIE_MAX_AGE,
  resolveUserIdentityForRequest,
} from '@/lib/user';
import { saveLead } from '@/lib/leads';

/** An X handle as the data provider defines it: 1–60 letters, digits, underscores. */
const handleSchema = z.string().min(1).max(60).regex(/^[A-Za-z0-9_]+$/);

/** Only x.com / twitter.com post links are stored. Anything else (or the empty
 *  string of a stripped page) becomes null and the route builds the link from
 *  the post id instead — a client-supplied href never reaches the page raw. */
const postUrlSchema = z
  .string()
  .max(500)
  .nullish()
  .transform((value) =>
    value && /^https:\/\/(x|twitter)\.com\/[^/\s]+\/status\/\d+/.test(value) ? value : null
  );

const saveSchema = z.object({
  handle: handleSchema,
  name: z.string().max(200).nullish(),
  followers: z.number().int().min(0).nullish(),
  verified: z.boolean().optional(),
  postId: z.string().min(1).max(40).regex(/^\d+$/).nullish(),
  postText: z.string().max(4000).nullish(),
  postUrl: postUrlSchema,
  postCreatedAtIso: z.string().max(40).nullish(),
  score: z.number().min(0).max(1).nullish(),
  sourceQuery: z.string().max(500).nullish(),
});

/**
 * POST /api/leads/save  { handle, name?, followers?, verified?, postId?, … }
 *
 * Saves the AUTHOR of a result row to the visitor's lead list (线索库) — one
 * row per handle; re-saving refreshes the snapshot. The identity is resolved
 * like every other data route (anonymous cookie or the signed-in account), so
 * the list moves with the visitor at login.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ?? 'Invalid request' }, { status: 400 });
  }
  const data = parsed.data;

  const identity = await resolveUserIdentityForRequest(request);
  await saveLead(identity.user, {
    handle: data.handle,
    name: data.name ?? null,
    followers: data.followers ?? null,
    verified: data.verified === true,
    postId: data.postId ?? null,
    postText: data.postText ?? null,
    postUrl: data.postUrl ?? (data.postId ? `https://x.com/${data.handle}/status/${data.postId}` : null),
    postCreatedAtIso: data.postCreatedAtIso ?? null,
    score: data.score ?? null,
    sourceQuery: data.sourceQuery ?? null,
  });

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ANON_COOKIE, identity.anonId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ANON_COOKIE_MAX_AGE,
  });
  return response;
}
