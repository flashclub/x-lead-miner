/**
 * Browser-side lead list (线索库) calls, shared by every board view (search
 * results, history, the lead list itself). The wire shape is exactly what the
 * server stores (src/lib/leads.ts) — keep the two in step.
 */
export interface LeadSnapshot {
  handle: string;
  name?: string | null;
  followers?: number | null;
  verified?: boolean;
  postId?: string | null;
  postText?: string | null;
  postUrl?: string | null;
  postCreatedAtIso?: string | null;
  score?: number | null;
  sourceQuery?: string | null;
}

// keepalive: the request must outlive the page — a visitor who stars a row
// and immediately navigates to the lead list must not lose it.
const post = (url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify(body),
  });

export function saveLeadRequest(lead: LeadSnapshot): Promise<Response> {
  // The route only accepts numeric tweet ids — anything else is simply omitted.
  const postId = lead.postId && /^\d+$/.test(lead.postId) ? lead.postId : null;
  return post('/api/leads/save', { ...lead, postId });
}

export function unsaveLeadRequest(handle: string): Promise<Response> {
  return post('/api/leads/unsave', { handle });
}
