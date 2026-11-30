'use client';

import { useRef, useState } from 'react';
import { saveLeadRequest, unsaveLeadRequest, type LeadSnapshot } from './leads-client';

/**
 * Which authors the visitor has saved to the lead list (线索库), plus the
 * optimistic toggle every board shares. The flag is per AUTHOR, so every row
 * of the same handle mirrors the same state. A failed request puts the star
 * back and raises `failed` — the board shows one shared error line.
 */
export function useSavedLeads(initialHandles: readonly string[]) {
  const [savedHandles, setSavedHandles] = useState<ReadonlySet<string>>(
    () => new Set(initialHandles)
  );
  const [failed, setFailed] = useState(false);
  const pendingRef = useRef<Set<string>>(new Set());

  /** Star (or unstar) the author. Resolves true once the server agrees. */
  async function toggle(lead: LeadSnapshot): Promise<boolean> {
    const handle = lead.handle;
    if (pendingRef.current.has(handle)) return false;
    const wasSaved = savedHandles.has(handle);
    pendingRef.current.add(handle);
    setFailed(false);
    setSavedHandles((current) => {
      const next = new Set(current);
      if (wasSaved) next.delete(handle);
      else next.add(handle);
      return next;
    });
    try {
      const response = await (wasSaved ? unsaveLeadRequest(handle) : saveLeadRequest(lead));
      if (!response.ok) throw new Error(`lead save failed (HTTP ${response.status})`);
      return true;
    } catch {
      // the server did not change — put the star back
      setSavedHandles((current) => {
        const next = new Set(current);
        if (wasSaved) next.add(handle);
        else next.delete(handle);
        return next;
      });
      setFailed(true);
      return false;
    } finally {
      pendingRef.current.delete(handle);
    }
  }

  return { savedHandles, failed, toggle };
}
