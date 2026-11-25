# Anlio AI — Adaptive Context-Graph Support Agent

An adaptable customer support agent that any business can set up from its own
data. See `Adaptive Context-Graph Support Agent — MVP Project Plan.md` for the
full plan.

**Status:** Phase 1, step 1 (foundations and infrastructure).

## Setup

```bash
npm install
cp .env.example .env.local   # Next.js
cp .env.example .env         # worker + scripts
# fill both in, then:
npm run check:infra
```

`check:infra` is step 1's gate. It validates the environment, asserts every
service sits in the EU, and pings Neon, Cognee Cloud, Gemini (chat and
embeddings) and Langfuse. It must pass before step 2 starts.

### What you need to provision

| Service | Notes |
| --- | --- |
| Neon Postgres | EU region (`eu-central-1`, `eu-west-2`, `eu-west-3`) — the region is in the host name. Our own database; holds session management only, never business records. |
| Cognee Cloud | EU workspace. Copy **API base URL**, **Tenant ID** and an API key from Connect → API Keys. Configure Gemini as both the LLM and the embedding provider in the workspace. |
| Google Gemini | One API key (Google AI Studio). Used by our code and by the Cognee workspace. |
| Langfuse | EU region: `https://cloud.langfuse.com`. |

Region choice is a one-way door for all four, so `ENFORCE_EU_REGIONS=true`
fails startup rather than letting a US project through. The Cognee workspace
region is not visible in the tenant URL, so it is declared in `COGNEE_REGION`.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run check:infra` | Step 1 gate: environment, EU regions, all service pings |
| `npm test` | Vitest |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run db:generate` / `db:migrate` | Drizzle migrations (used from step 2) |

## Layout

```
src/app/                  Next.js App Router
src/lib/config/env.ts     the only place process.env is read; EU region assertion
src/lib/logging/          logger that drops message text, keys and tokens
src/lib/crypto/           AES-256-GCM for session credentials
src/lib/db/               Neon + Drizzle
src/lib/cognee/           Cognee Cloud HTTP client
src/lib/llm/              Gemini (platform key now, per-session keys from Phase 3)
src/lib/observability/    Langfuse
scripts/                  one-off and gate scripts
worker/                   Node worker: long jobs, hourly sweeper (from step 3)
```

## Conventions

- **Nothing reads `process.env` directly.** Import `getEnv()` from
  `@/lib/config/env` so a missing variable fails at startup, not mid-request.
- **Server logs carry no message text, keys or tokens.** Use `logger` with an
  event name and flat fields; values are scrubbed before they are written.
  Conversation content belongs in Langfuse traces, not logs.
- **Credentials are encrypted with the session ID and field name as AAD**, so a
  ciphertext cannot be moved to another row or column and still decrypt.

## Known issues

- `npm audit` reports 4 moderate advisories, all from `esbuild` bundled inside
  `drizzle-kit`. Dev-only and transitive; fixing it means downgrading
  `drizzle-kit` to 0.18, so it stands.
