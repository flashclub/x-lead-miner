import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ANON_COOKIE,
  ANON_COOKIE_MAX_AGE,
  resolveUserIdentityForRequest,
} from '@/lib/user';
import { unsaveLead } from '@/lib/leads';

const unsaveSchema = z.object({
  handle: z.string().min(1).max(60).regex(/^[A-Za-z0-9_]+$/),
});

/**
 * POST /api/leads/unsave  { handle }
 *
 * Removes one saved author from the visitor's lead list (线索库). Ownership
 * is implicit: the row is addressed by (resolved identity, handle), so a
 * visitor can only ever remove their own leads.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = unsaveSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ?? 'Invalid request' }, { status: 400 });
  }

  const identity = await resolveUserIdentityForRequest(request);
  const removed = await unsaveLead(identity.user.id, parsed.data.handle);

  const response = NextResponse.json({ ok: true, removed });
  response.cookies.set(ANON_COOKIE, identity.anonId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ANON_COOKIE_MAX_AGE,
  });
  return response;
}
