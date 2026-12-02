# Anlio AI — Adaptive Context-Graph Support Agent

An adaptable customer support agent that any business can set up from its own
data. A business owner connects their Supabase (read-only) and their Notion
(the back office), designs their own ontology by chatting with the Onboarding
Agent, and gets a support agent with a Cognee brain that remembers every
customer, follows the business's rules, hands sensitive work to people in
Notion, explains every decision, and keeps learning.

**Status:** plan v2 agreed on 2 Dec 2026. Phase 1 (Foundation and data) is
done: workspaces, the NordHaus demo in Supabase with read-only access, schema
discovery, the ontology format and the engine that builds a Cognee brain.
Next is Phase 2, the Onboarding Agent.
The plan is [docs/mvp-project-plan.md](docs/mvp-project-plan.md); what is built
and decided is tracked in [docs/progress.md](docs/progress.md).

## Overview

- **Onboarding by conversation:** connect Supabase, describe the business,
  design the ontology with the Onboarding Agent, connect Notion, set up the back
  office, build the brain. No code changes per business.
- **Front-line agent:** chats with customers, recalls from the brain, routes by
  seven case types, and acts only through fixed decision rules.
- **Back office in Notion:** sensitive work becomes a request a person
  completes; the customer gets an outcome email.
- **Back-office agents:** case briefs, weekly insights, quality checks,
  knowledge drafts, ontology proposals.
- **A brain that learns:** conversations, decisions, feedback and staff outcomes
  flow back into Cognee; the ontology evolves with the owner's approval.

**Rules the build holds itself to**

- The client's Supabase is read-only. Everything the system writes goes to the
  Notion back office, and to our own Neon and Cognee.
- Routing and approvals are deterministic decision rules, never the model's own
  choice. The agent never moves money or changes records.
- The customer ID always comes from the session, never from the model.
- The AI proposes, the owner approves, code enforces.
- Working MVP, not a production system: minimal testing, low AI-credit use.

## Stack

TypeScript throughout: Next.js for UI and route handlers, a Node worker for long
jobs, Neon (Postgres + Prisma) for accounts and workspaces, Neon Auth (Better
Auth) for login, Google Gemini for reasoning and image checks, LangChain.js for
agents, Cognee Cloud for memory, Supabase for client data, Notion for the back
office, Brevo for email, Langfuse for traces, Zod for every structured output.
Hosted on Render (Frankfurt).

## Setup

```bash
npm install
cp .env.example .env.local   # Next.js
cp .env.example .env         # worker + scripts
# fill both in, then:
npm run check:infra
```

`check:infra` validates the environment, asserts every service sits in the EU,
and pings Neon, Cognee Cloud, Gemini (chat and embeddings) and Langfuse.

### What you need to provision

| Service | Notes |
| --- | --- |
| Neon Postgres | EU region (`eu-central-1`, `eu-west-2`, `eu-west-3`); the region is in the host name. Our own database: accounts, workspaces, session management, never business records. Needs the pooled URL (`DATABASE_URL`) and the unpooled one (`DIRECT_URL`) |
| Cognee Cloud | EU workspace. API base URL, Tenant ID and an API key from Connect → API Keys. Gemini as both LLM and embedding provider |
| Google Gemini | One platform API key (Google AI Studio), also configured in the Cognee workspace |
| Langfuse | EU region: `https://cloud.langfuse.com` |
| Notion | Back office. Internal integration token for local development; OAuth for clients (Phase 2) |
| Supabase | Demo business data, EU region. `DEMO_SUPABASE_ADMIN_URL` (pooler URI), used only by the seed and setup scripts |
| Neon Auth, Brevo, Render | Added in Phases 2, 4 and 7 |

Region choice is a one-way door, so `ENFORCE_EU_REGIONS=true` fails startup
rather than letting a US project through. The Cognee workspace region is not
visible in the tenant URL, so it is declared in `COGNEE_REGION`.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run worker` | Node worker: hourly sweeper and long jobs |
| `npm run sweep` | One sweep, then exit |
| `npm run check:infra` | Environment, EU regions, all service pings |
| `npm run gen:key` | Writes a fresh 32-byte `SESSION_MASTER_KEY` into `.env` |
| `npm run seed:nordhaus` | NordHaus demo data into our Supabase (`-- --small` for testing) |
| `npm run setup:nordhaus` | Read-only role, NordHaus workspace, ontology v1 (re-run after seeding) |
| `npm run discover -- --workspace <id>` | Schema discovery through the read-only role |
| `npm run brain:build` | Sync the workspace into Cognee and build the graph (uses AI credits) |
| `npm run cognee:ask -- "<q>" --customer C-0012` | Ask the brain (uses AI credits) |
| `npm run models` | Gemini models this key can call (`-- --probe` to actually call them) |
| `npm test` | Vitest |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Create and apply a migration (dev) |
| `npm run db:deploy` | Apply pending migrations (CI, deploy) |
| `npm run db:generate` | Regenerate the Prisma client |
| `npm run db:studio` | Browse the database |

## Layout

```
docs/                     plan (v2) and progress tracking
src/app/                  Next.js App Router
src/lib/config/env.ts     the only place process.env is read; EU region assertion
src/lib/logging/          logger that drops message text, keys and tokens
src/lib/crypto/           AES-256-GCM for stored credentials
prisma/                   Prisma schema and migrations (workspaces, ontologies, memory index)
src/generated/prisma/     generated Prisma client (gitignored)
src/lib/db/               Neon + Prisma client
src/lib/workspace/        workspace service, resource register, deletion job, sweeper
worker/                   Node worker entry point
src/lib/cognee/           Cognee Cloud HTTP client
src/lib/supabase/         read-only client and schema discovery
src/lib/ontology/         ontology format, NordHaus ontology, schema check
src/lib/engine/           ontology + Supabase → documents → Cognee, memory index
supabase/                 NordHaus schema and the read-only role script
src/lib/llm/              Gemini
src/lib/notion/           Notion client and deletion adapters (back office)
src/lib/observability/    Langfuse
scripts/                  one-off and check scripts
```

## Conventions

- **Nothing reads `process.env` directly.** Import `getEnv()` from
  `@/lib/config/env` so a missing variable fails at startup, not mid-request.
- **Server logs carry no message text, keys or tokens.** Use `logger` with an
  event name and flat fields. Conversation content belongs in Langfuse traces,
  not logs.
- **Credentials are encrypted with the owning ID and field name as AAD**, so a
  ciphertext cannot be moved to another row or column and still decrypt.
- **Register every resource a workspace creates, as you create it.** An
  unregistered resource cannot be deleted later, which would break the deletion
  receipt's promise.
- **A deletion step may only report `skipped` when a read proved there was
  nothing to do.** Not on a 404, not on an error, not because the adapter is
  missing.
- **Never write to the client's Supabase.** Reads go through the read-only role
  and parameterised queries built from the ontology; the model never writes SQL.
- **Migrations use `DIRECT_URL`,** the unpooled Neon host. `prisma.config.ts`
  is the one place that reads `process.env` directly: it runs in the CLI,
  before the app's env module exists.

## Things that bit us, so they stay written down

- **`SESSION_MASTER_KEY` must decode to exactly 32 bytes.** Copying it through
  a terminal loses the base64 padding. Use `npm run gen:key`.
- **Gemini's ListModels lies.** A model can be advertised and still answer 404
  or 429. `npm run models -- --probe` is the only reliable answer.
  `gemini-3-flash-preview` is the lowest version this key can call; it is a
  preview model, so expect to move it.
- **The Gemini SDK defaults to API version `v1`,** where the 3.x flash family
  is not exposed. `clientForKey` pins `v1beta`.
- **Langfuse needs SDK v6.** The v3 ingestion endpoint was switched off on
  Langfuse Cloud on 19 Nov 2026. v6 exports through OpenTelemetry, so the span
  processor must be registered before any observation is created.
- **A Langfuse trace write cannot fail loudly.** `check:infra` verifies
  credentials with a read, and checks ingestion separately with a flushed trace.
- **Supabase turns on row-level security for new tables,** which hides every
  row from a role without a policy. The read-only script adds a select-only
  policy per table; re-run it after adding tables.
- **pg turns `date` columns into local-midnight Dates,** which shift a day in
  ISO form. The engine reads them as text.
- **Cognee's API uses camelCase fields:** `/api/v1/add` takes `data`,
  `/api/v1/search` takes `searchType`, and dataset deletion takes the UUID, not
  the name.

## Known issues

- `npm audit` reports 3 high advisories, all from `effect` inside
  `@prisma/config`, which only the Prisma CLI loads. Dev-only and transitive.
- `prisma init` writes agent instruction files into `.claude/skills`,
  `.windsurf/skills` and `.agents/`, fetched from GitHub. They were removed;
  `npx prisma init` would bring them back.
- The real-Neon tests in `src/lib/session/deletion.test.ts` can exceed Vitest's
  5s default timeout; they pass at 30s.
