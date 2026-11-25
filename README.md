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
| `npm run gen:key` | Writes a fresh 32-byte `SESSION_MASTER_KEY` into `.env` |
| `npm run models` | Gemini models this key can call (`-- --probe` to actually call them) |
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

## Things that bit us, so they stay written down

- **`SESSION_MASTER_KEY` must decode to exactly 32 bytes.** Copying it through
  a terminal loses the base64 padding. Use `npm run gen:key`, which writes the
  value into the env file directly.
- **Gemini's ListModels lies.** A model can be advertised and still answer 404
  ("no longer available to new users") or 429 ("high demand"). `npm run models
  -- --probe` is the only reliable answer. `gemini-3-flash-preview` is the
  lowest version this key can call; it is a preview model, so expect to move it.
- **The Gemini SDK defaults to API version `v1`,** where the 3.x flash family
  is not exposed. `clientForKey` pins `v1beta`.
- **Langfuse needs SDK v6.** The v3 ingestion endpoint was switched off on
  Langfuse Cloud on 19 Nov 2026 and returns 410 for traces. v6 exports through
  OpenTelemetry, so the span processor must be registered before any
  observation is created.
- **A Langfuse trace write cannot fail loudly** — the SDK swallows its own
  errors by design. `check:infra` therefore verifies credentials with a *read*
  against the public API, and checks the ingestion path separately with a real
  flushed trace.

## Known issues

- `npm audit` reports 4 moderate advisories, all from `esbuild` bundled inside
  `drizzle-kit`. Dev-only and transitive; fixing it means downgrading
  `drizzle-kit` to 0.18, so it stands.
