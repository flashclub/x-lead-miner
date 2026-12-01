<div align="center">

# X Lead Miner

**Find people on X who are ready to buy — before your competitors do.**

Real-time buyer-intent mining: search X with plain intent phrases, get the posts back<br>
instantly, and watch a locally-trained AI model score every one of them 0–100.<br>
A scored, ranked lead queue — not another firehose.

[![Live demo](https://img.shields.io/badge/live%20demo-x--lead--miner.ideaguard.dev-f59e0b?style=flat-square)](https://x-lead-miner.ideaguard.dev)
[![CI & Deploy](https://img.shields.io/github/actions/workflow/status/flashclub/x-lead-miner-site/deploy.yml?branch=main&label=CI&style=flat-square)](https://github.com/flashclub/x-lead-miner-site/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-111111?style=flat-square)](#license)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)

<img src="docs/img/hero-banner.png" width="100%" alt="A chaotic stream of X posts passes through a glowing amber filter and resolves into ranked, glowing lead cards">

**[Try the live demo](https://x-lead-miner.ideaguard.dev)** — no sign-up, free quota, works instantly

</div>

<br>

Every day, thousands of people post their purchase intent in public:
*"anyone recommend a CRM"*, *"is there an app that…"*, *"looking for an agency"*.
X's own search buries them in noise. X Lead Miner watches the phrases buyers
actually type, scores every hit with a distilled intent model, and turns the
firehose into a queue you can work through — replies stay yours, nothing is
ever auto-sent.

<img src="docs/img/screenshot-dashboard.png" width="100%" alt="Lead search in dark mode: intent-phrase composer on top, a table of scored posts ranked 100 → 0 below">

## What's inside

- **Intent-first search** — one-click intent phrase chips ("anyone recommend",
  "alternative to", "switching from"…) plus topic keywords, timeframe,
  min-engagement, language and reply filters; X advanced operators pass
  straight through for power users.
- **Async AI scoring** — results render the moment the provider responds;
  each post is then scored independently by a distilled intent model.
  Score badges per post, per-post latency on hover, advanced filters
  (min score, verified only, follower floor, keyword include/exclude,
  one-per-author) over everything on screen.
- **Leads board & person dossier** — ★ any author to save them, then click a
  row to open their dossier: profile, join date, bio and recent tweets — each
  scored locally, so you can judge the person before you reply.
- **Search history** — every run is recorded and grouped by term; scores
  backfill automatically for anything the scorer missed.
- **MCP server** — Claude Code, Cursor and any streamable-HTTP client can
  mine scored leads as tools (below).
- **Browser extension** — the same model scores tweets inline while you
  browse x.com.
- **Bilingual UI** (English / 中文) and light / dark themes.

<img src="docs/img/screenshot-person.png" width="100%" alt="Clicking a lead opens a right-hand dossier: profile, bio, join date, and the person's recent tweets each scored 0–100">

## MCP server — mine leads from your AI agent

X Lead Miner ships an [MCP](https://modelcontextprotocol.io) server so your
coding agents can search scored leads without opening the site.

**Claude Code** — zero commands inside this repo (`.mcp.json` is committed and
auto-discovered), or from anywhere:

```bash
claude mcp add --transport http x-lead-miner https://x-lead-miner.ideaguard.dev/api/mcp
```

**pi** (built-in MCP, 0.99+): `pi mcp add x-lead-miner --url https://x-lead-miner.ideaguard.dev/api/mcp`
**Claude web / desktop**: Settings → Connectors → Add custom connector → paste the URL.
**Cursor / others**: any streamable-HTTP client takes the same URL.

| tool | what it does |
| --- | --- |
| `search_leads` | X advanced-syntax search; every result comes back scored, ranked high → low |
| `score_text` | score 1–100 arbitrary texts 0–1 with the same model |
| `get_history` | recorded searches + scores (needs auth — not open yet) |

Then just ask your agent:

```text
Use x-lead-miner to search "anyone recommend" CRM lang:en,
give me the top 5 by score with links.
```

Stateless streamable HTTP; no auth yet — a token is planned before the URL is
shared publicly. Verify anytime with `node scripts/mcp-e2e.mjs` against a
running server.

## The intent model

Distilled from a Gemini 2.5 Flash teacher into a **199 KB artifact**:

```text
X post text ──▶ frozen bge-base-en-v1.5 (768-d) ──▶ MLP 768-64-1 ──▶ sigmoid ──▶ 0–1
```

| metric (held-out test, n=1,179) | score |
| --- | --- |
| precision@5 | 1.00 |
| precision@10 | 1.00 |
| accuracy @0.5 | 0.886 |

Trained on **7,866 labeled X posts** (2,850 intent / 5,016 noise) collected
via 27 query families including hard negatives — "recommend me some anime" is
*not* a lead. The artifact is 49k parameters and scores in ~0.1–0.2 s per post
in production, straight inside the Cloudflare Worker (embeddings from Workers
AI, bundled head weights, no Python in prod).

⚠️ Labels are teacher-generated (no human gold set): the metrics measure
agreement with the teacher (~90% human agreement per a 50-sample audit).
Complaint-style intent is under-detected — it misses recall, never pollutes
the queue. Full pipeline, audit sample and lessons learned:
[flashclub/x-lead-intent-pipeline](https://github.com/flashclub/x-lead-intent-pipeline)

## How it works

```text
Browser ──▶ Next.js 15 (OpenNext) ──▶ Cloudflare Workers (free tier)
                │                          │
                │                          ├── Workers AI ──▶ bge-base-en-v1.5 embeddings
                │                          │     └── bundled MLP head ──▶ intent score
                │                          ├── D1 (SQLite) — leads, history
                │                          └── AI API Key (aiapikey.ai) ──▶ live X posts
                │
                └──▶ POST /api/leads/score ──▶ (local dev only) FastAPI sidecar,
                                               same head in PyTorch ──▶ per-post latency
```

- Search returns **instantly** — scoring is async, streamed per post.
- Production scores **inside the Worker**; the FastAPI sidecar is the
  local-development path.
- No login, no paywall for the demo; search is IP-rate-limited to protect
  the data quota.

<img src="docs/img/screenshot-leads.png" width="100%" alt="The Leads board: saved authors, one row each, with the post that surfaced them">

## Browser extension

`extension/` is a zero-dependency Chrome MV3 extension that reads tweets
straight from the x.com DOM and shows the intent score next to each
timestamp. It only calls `POST /api/leads/score`, so it works independently
of the site's search backend. Load it unpacked via `chrome://extensions` →
*Developer mode* → *Load unpacked*.

## Tech stack

| layer | choice |
| --- | --- |
| framework | Next.js 15 (App Router) + OpenNext → Cloudflare Workers |
| styling | Tailwind CSS v4, token-driven themes (light / dark) |
| i18n | next-intl (EN / ZH) |
| ML | bge-base-en-v1.5 (frozen, Workers AI) + 49k-param MLP head |
| serving | Workers AI in production · FastAPI sidecar (CPU fp32) for local dev |
| database | Cloudflare D1 (SQLite at the edge) |
| agents | MCP streamable-HTTP server (official TypeScript SDK) |

## Run locally

```bash
pnpm install
pnpm exec prisma generate

# intent sidecar (optional — production scores via Workers AI instead)
cd intent && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
AIAPIKEY_KEY=... MULERUN_API_KEY=... python3 collect_bulk.py     # collect
MULERUN_API_KEY=... python3 label.py --in data/posts_10k.jsonl     # label
python3 train.py --data data/labeled_10k.jsonl --out model         # train
python3 serve.py                                                   # :5019

# app
cp .env.example .env   # AIAPIKEY_KEY + INTENT_SERVICE_URL=http://127.0.0.1:5019
pnpm dev               # http://localhost:3019
```

Environment variables (all optional — features degrade gracefully):

| var | enables |
| --- | --- |
| `AIAPIKEY_KEY` | live X search |
| `INTENT_SERVICE_URL` | per-post intent scoring (local dev) |
| `MULERUN_API_KEY` | intent-model labeling (offline pipeline) |

## Deploy (GitHub Actions, free)

`Settings → Secrets and variables → Actions`, add `CLOUDFLARE_API_TOKEN`
(Edit Workers template) + `CLOUDFLARE_ACCOUNT_ID`, then
**Actions → CI & Deploy → Run workflow** — or just push to `main`. GitHub
runners build OpenNext and push to Cloudflare: no local build, no server.

## License

MIT (code). Post content belongs to its authors; collected data is not
redistributed.
