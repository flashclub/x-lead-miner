import { getD1 } from './db';
import type { LeadSnapshot } from './leads-client';

/**
 * Saved leads ("线索库") on raw D1 SQL, like the rest of the data layer (see
 * src/lib/user.ts). A lead is an X USER the visitor starred in the search
 * results — one row per (owner, handle). The row snapshots the author fields
 * and the post that surfaced them; re-saving the same author refreshes the
 * snapshot and swaps the post only when the new one scores higher. Anonymous
 * visitors get rows under their cookie id, so the list moves with them at
 * login (identity adoption lives in src/lib/user.ts). Server-side only.
 */

const LEAD_COLS =
  '"id","userId","handle","name","followers","verified","bio","postId","postText","postUrl","postCreatedAtIso","score","sourceQuery","note","status","createdAt","updatedAt"';

/** The post is kept for context only — cap it, like the history snapshot. */
const POST_TEXT_LIMIT = 1000;

export interface LeadRow {
  id: string;
  userId: string;
  handle: string;
  name: string | null;
  followers: number | null;
  /** sqlite INTEGER 0/1 */
  verified: number;
  bio: string | null;
  postId: string | null;
  postText: string | null;
  postUrl: string | null;
  postCreatedAtIso: string | null;
  score: number | null;
  sourceQuery: string | null;
  note: string | null;
  status: string;
  /** sqlite datetime string (UTC), e.g. "2026-11-28 15:23:23" */
  createdAt: string;
  updatedAt: string;
}

/** What the browser sends when a visitor saves the author of a board row
 *  (src/lib/leads-client.ts owns the shape). */
export type LeadInput = LeadSnapshot;

/** Insert the lead, or refresh the row when the author is already saved.
 *  Recording failures are the caller's to surface (the route returns 500). */
export async function saveLead(user: { id: string }, lead: LeadInput): Promise<void> {
  const db = await getD1();
  const profile = [lead.name ?? null, lead.followers ?? null, lead.verified === true ? 1 : 0];
  const post = [
    lead.postId ?? null,
    lead.postText ? lead.postText.slice(0, POST_TEXT_LIMIT) : null,
    lead.postUrl ?? null,
    lead.postCreatedAtIso ?? null,
    lead.score ?? null,
    lead.sourceQuery ?? null,
  ];

  try {
    await db
      .prepare(
        `INSERT INTO "x_lead_miner_lead"
           ("id","userId","handle","name","followers","verified","postId","postText","postUrl","postCreatedAtIso","score","sourceQuery","status","createdAt","updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(crypto.randomUUID(), user.id, lead.handle, ...profile, ...post)
      .run();
    return;
  } catch {
    // Already saved: the unique (userId, handle) index rejected the insert —
    // fall through and refresh. Any other failure re-throws on the UPDATE.
  }

  const existing = await db
    .prepare(`SELECT "score" FROM "x_lead_miner_lead" WHERE "userId" = ? AND "handle" = ?`)
    .bind(user.id, lead.handle)
    .first<{ score: number | null }>();
  const keepSavedPost = existing !== null && (existing.score ?? -1) > (lead.score ?? -1);

  // Author fields always refresh — a value the browser did not send keeps
  // the stored one. The post (the evidence) only yields to a higher score.
  const profileSet =
    '"name" = COALESCE(?, "name"), "followers" = COALESCE(?, "followers"), "verified" = MAX("verified", ?)';
  const postSet =
    '"postId" = ?, "postText" = ?, "postUrl" = ?, "postCreatedAtIso" = ?, "score" = ?, "sourceQuery" = ?';
  await db
    .prepare(
      keepSavedPost
        ? `UPDATE "x_lead_miner_lead" SET ${profileSet}, "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = ? AND "handle" = ?`
        : `UPDATE "x_lead_miner_lead" SET ${profileSet}, ${postSet}, "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = ? AND "handle" = ?`
    )
    .bind(...(keepSavedPost ? [...profile, user.id, lead.handle] : [...profile, ...post, user.id, lead.handle]))
    .run();
}

/** Remove one saved author. Returns false when no such lead existed. */
export async function unsaveLead(userId: string, handle: string): Promise<boolean> {
  const db = await getD1();
  const result = await db
    .prepare('DELETE FROM "x_lead_miner_lead" WHERE "userId" = ? AND "handle" = ?')
    .bind(userId, handle)
    .run();
  const meta = (result as { meta?: { changes?: number } }).meta;
  return (meta?.changes ?? 0) > 0;
}

/** Every saved author of a user, best lead first (unscored rows last). */
export async function listLeads(userId: string): Promise<LeadRow[]> {
  const db = await getD1();
  const out = await db
    .prepare(
      `SELECT ${LEAD_COLS} FROM "x_lead_miner_lead" WHERE "userId" = ? ORDER BY "score" DESC, "createdAt" DESC`
    )
    .bind(userId)
    .all<LeadRow>();
  return out.results ?? [];
}

/** Just the handles — enough for the search results to show their ★ state. */
export async function listSavedHandles(userId: string): Promise<string[]> {
  const db = await getD1();
  const out = await db
    .prepare('SELECT "handle" FROM "x_lead_miner_lead" WHERE "userId" = ?')
    .bind(userId)
    .all<{ handle: string }>();
  return (out.results ?? []).map((row) => row.handle);
}
