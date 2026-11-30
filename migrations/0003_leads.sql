-- 0003 — saved leads ("线索库").
--
-- One row per (owner, X handle): an X USER the visitor pulled out of the
-- search results to work later. The row snapshots the author fields and the
-- post that surfaced them (the "evidence" — the runtime swaps it only for a
-- higher-scored post of the same author). bio / note / status are reserved
-- for profile enrichment and pipeline steps; they stay NULL / 'new' for now.
--
-- Idempotent (IF NOT EXISTS) on purpose: the runtime mirrors these statements
-- in src/lib/db.ts, so an instance whose migration step was skipped (the CI
-- step is continue-on-error) heals itself on first use.
--
-- Column names are camelCase, matching the Prisma model fields exactly
-- (same convention as 0001 / 0002).

CREATE TABLE IF NOT EXISTS "x_lead_miner_lead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "name" TEXT,
    "followers" INTEGER,
    "verified" INTEGER NOT NULL DEFAULT 0,
    "bio" TEXT,
    "postId" TEXT,
    "postText" TEXT,
    "postUrl" TEXT,
    "postCreatedAtIso" TEXT,
    "score" REAL,
    "sourceQuery" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "x_lead_miner_lead_userId_handle_key" ON "x_lead_miner_lead"("userId", "handle");
CREATE INDEX IF NOT EXISTS "x_lead_miner_lead_userId_createdAt_idx" ON "x_lead_miner_lead"("userId", "createdAt");
