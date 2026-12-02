# Progress

Shared working file. The plan is [mvp-project-plan.md](mvp-project-plan.md)
(version 2, 2 Dec 2026). This file records what is actually built, what was
decided along the way, and what is still open.

**Now:** plan v2 agreed and the first-plan code removed. Next: Phase 1 step 5,
the workspace model.

| Phase | State |
| --- | --- |
| 1 · Foundation and data | **in progress**: infrastructure, encryption, deletion job, Notion client built; Supabase, ontology and engine open |
| 2 · Onboarding Agent (backend + frontend) | planned |
| 3 · Front-line and back-office agents (3a working path, 3b completion) | planned |
| 4 · Data privacy, guardrails, core services | planned |
| 5 · Product and demo readiness | planned |
| 6 · Final testing (local, small data) | planned |
| 7 · Render deployment | planned |

**Working agreements**

- Working MVP, not a production system. Each step is checked by running it once;
  a test is written only when a bug turns up.
- Keep AI-credit use low: small data (`--small`), AI scenarios run once, no test
  re-runs after deployment.
- Phases are brainstormed and approved one at a time before building.

---

## Phase 1 — Foundation and data

> **Goal:** connect to a business's Supabase, read its data, and build a Cognee
> brain from an ontology.
>
> **Done when:** `cognee:ask "What did customer C-0012 order?"` answers correctly
> from the Supabase demo data.

| # | Step | State |
| --- | --- | --- |
| 1 | Infrastructure (env, EU regions, logging, encryption, clients, `check:infra`) | **done** (Supabase to be added to `check:infra`) |
| 2 | Deletion job, sweeper, worker | **done**, to be adapted to the workspace model |
| 3 | Notion client and deletion adapters (back office) | **done**, kept |
| 4 | Cleanup of first-plan code (see below) | **done** |
| 5 | Workspace model replacing the 7-day session model | open |
| 6 | Demo business in Supabase (NordHaus in `public`, seeded) | open |
| 7 | Read-only role script; encrypted connection string | open |
| 8 | Schema discovery | open |
| 9 | Ontology format (Zod) + hand-written NordHaus ontology | open |
| 10 | Engine: ontology + Supabase → Cognee, memory index, `cognee:ask` | open |

### Cleanup (step 4, done 2 Dec 2026)

Removed so the code matches plan v2 (recoverable from git, commit `f4ac7d1`):

- `src/lib/notion/nordhaus.ts`, `src/lib/notion/seed-nordhaus.ts`
- `scripts/notion-schema.ts`, `scripts/notion-verify.ts`, `scripts/seed-nordhaus.ts`
  and their npm scripts
- `docs/notion-schema.json`
- `NORDHAUS_ROOT_PAGE_ID` in `.env.example` and `env.ts`
- The Next.js starter page and `public/*.svg`

Kept: infrastructure, Notion client and deletion adapters, deletion job and
sweeper, `NOTION_TOKEN` as the local-development fallback. The Notion deletion
test now creates throwaway child pages under `NOTION_TEST_PARENT_PAGE_ID`
(test-only, optional; the suite skips without it).

Outside the code: the old "NordHaus Support System" Notion page (19 databases)
is left untouched until Phase 2 creates a fresh back office; then it can be
archived. The two DealPilot databases should be removed from the integration's
access in Notion's settings.

### What was built under plan v1 (25–28 Nov 2026)

**Step 1 — Repo and infrastructure.** Next.js 16 + TypeScript + Tailwind +
ESLint. One env reader, EU-region assertion, redacting logger, credential
encryption, clients for Neon, Cognee, Gemini and Langfuse, and
`npm run check:infra` (7/7 green against live credentials).

**Step 2 — Session service on Neon.** Prisma schema and migrations for sessions,
resources, deletion steps and receipts. `createSession` inserts the row first so
credential encryption can bind to the ID; `requireUsableSession` refuses
unknown, expired and deleting sessions; `registerResource` is an idempotent
upsert. Under plan v2 this becomes the workspace model.

**Step 3 — Deletion job and hourly sweeper.** Ordered, resumable steps; a step
may skip only when a read proved nothing is there; receipt and row deletion in
one transaction; `for update skip locked` with a 5-minute claim lease; node-cron
worker with overlap protection. Verified end to end: a session with a real
Cognee dataset and Langfuse trace deleted to a receipt.

**Step 4 — Notion mode.** Paced Notion client with retries; NordHaus concept map
and live verification; NordHaus seeded into Notion (332 rows); Notion deletion
adapters. Under plan v2 the client and deletion adapters stay; the business-data
part is replaced by Supabase.

---

## Decisions

### Plan v2 (2 Dec 2026)

| Decision | Why |
| --- | --- |
| Client business data in **Supabase, read-only**; no writes to the client's Supabase, no `support` schema, no Supabase↔Notion sync | Clients connect their data during onboarding; read-only is simpler and easier to trust |
| **Notion stays as the back office**, with a 4-database contract (Requests, Decisions, Staff & Roles, Decision Rules) + Reports page, created or mapped | Staff work in Notion; a fixed contract keeps agents reliable whatever the client already has |
| **Ontology designed by the client in onboarding chat**; Phase 1 builds only the format and the engine | The key feature of the product; the engine is the contract between phases |
| Ontology types take **core roles**; Conversation, Decision, Preference, Insight are locked | Generic tools and privacy depend on them |
| The **ontology evolves** through signals, a weekly Steward, owner approval, versioning and backfill | The brain should keep learning without the agent changing its own structure |
| **Email + password login with Neon Auth (Better Auth)**, password reset, nothing more | Owners need to come back to their workspace; no extra auth service |
| **No anonymous visitors or public demo**; landing offers only "Set up your business" | Raj's call |
| **Workspaces don't expire**; disconnect/delete erases what we hold; the client's Notion stays theirs | Replaces the 7-day visitor session |
| Phase 3 split into **3a working path** and **3b completion**; Phase 5 is product and demo readiness only | Build each agent once; protect the finished system in Phase 4 |
| Front-line agent uses **our own tools**; back-office agents **read via MCP, write via the adapter** | Safety for customer-facing work; the plugin story for back office |
| **Brevo** for the outcome email | EU provider, simple API |
| **Render (Frankfurt)**, paid instances; prod and dev on the same accounts, separated by Neon branch, Cognee prefix, Langfuse tag | Free instances sleep; the worker must run continuously |
| Testing local only, small data; no test re-runs on Render | Minimal testing and AI-credit budget |
| *Proposed, awaiting approval:* platform Gemini key only, per-session key removed | Owners are logged in and the platform pays |

### Plan v1 decisions that still hold

| Decision | Why |
| --- | --- |
| `getEnv()` is the only reader of `process.env` (except `prisma.config.ts`) | A missing variable fails at startup, not mid-request |
| EU regions asserted in code; `COGNEE_REGION` declared by hand | Region is a one-way door; the Cognee host doesn't name its region |
| Logger takes an event name plus flat fields; no message text, keys or tokens | Makes the rule structural |
| Credentials encrypted with ID + field name as AAD | A ciphertext can't be moved to another row or column |
| Deletion: skip only after a read proved nothing is there; adapters throw by default | A receipt must never claim erasure while data remains |
| Cognee deletion resolves name → id and reads back | The delete route takes a UUID; a 404 is not proof of absence |
| Langfuse deletion trusts the acknowledged DELETE | Deletion is asynchronous; the read API lags |
| `@prisma/adapter-pg`, not the Neon HTTP driver; `DIRECT_URL` for migrations | Real transactions for `skip locked`; Migrate needs a direct connection |
| 5-minute claim lease (`claimed_at`) | Stops a second sweeper re-claiming a fresh deletion |
| Prisma (not Drizzle), Prisma enums | Raj's choice; typed statuses |
| Notion SDK default API version (2025-09-03), data source IDs | Relations and parents point at data sources |
| Notion page deletion reads state before archiving | Archiving an archived page errors on retry |
| Cognee Cloud, not self-hosted | Raj's choice; no container to run |
| Langfuse SDK v6, checked by a read | v3 ingestion is switched off; the SDK swallows write errors |
| Gemini SDK pinned to `v1beta`; `gemini-3-flash-preview` | `v1` doesn't expose 3.x flash; the lowest model this key can call |
| `sslmode=verify-full` | Keeps today's behaviour when `pg` v9 weakens `require` |

### Plan v1 decisions replaced

| Decision | Replaced by |
| --- | --- |
| NordHaus business data in Notion, `NORDHAUS` concept map, Notion seed | NordHaus in Supabase; ontology format + engine |
| Supabase mode with a `support` schema and Supabase↔Notion sync | Read-only Supabase; all writes to Notion |
| Anonymous 7-day sessions, visitor brings own Gemini key | Logged-in owners, non-expiring workspaces, platform key (proposed) |
| Internal integration token for Notion, OAuth deferred | Notion OAuth in Phase 2; token only for local development |
| Golden and red-team test suites in Langfuse | Manual checks on small data in Phase 6 |

---

## Open questions

- **Notion OAuth on localhost:** not yet known whether Notion accepts a
  `localhost` redirect; if not, the token fallback is used locally until
  deployment.
- **Cognee ontology upload** (`/api/v1/ontologies`) and the `improve`,
  `conflicts`, `remember/entry` routes are documented by the tenant but not yet
  run. If the ontology upload misbehaves, `graphModel` alone is enough.
- **Gemini cost of a full brain build** (~300–500 records) to be measured on
  NordHaus.
- **The Langfuse deletion step cannot confirm its own work** (asynchronous
  deletion, lagging read API).
- **Embedding dimensions** must match between the Cognee workspace and
  `gemini-embedding-001` (3072); changing it later needs a prune.
- **`gemini-3-flash-preview` is a preview model** and will be retired.
- **Notion has no hard delete through the API**; archiving moves pages to the
  trash, emptied after 30 days.
- **Test timeouts:** the real-Neon tests in `deletion.test.ts` can exceed
  Vitest's 5s default; they pass at 30s.

---

## Log

| Date | What |
| --- | --- |
| 2026-11-25 | Repo scaffolded, step 1 built, `check:infra` green 7/7. Langfuse v3 → v6. Cognee Cloud instead of self-hosted. |
| 2026-11-25 | Step 2: Prisma instead of Drizzle; session service and resource register. 27 tests green. |
| 2026-11-25 | Step 4: Notion client, concept map, NordHaus seeded (332 rows), Notion deletion adapters. 48 tests green. |
| 2026-11-25 | Step 3: deletion job, sweeper and worker; pg adapter after the concurrency test exposed Neon HTTP. Verified end to end. |
| 2026-11-28 | Status check: typecheck and lint clean; 48/48 tests pass at a 30s timeout. Minimal-testing approach agreed. |
| 2026-12-02 | Plan v2 agreed phase by phase: Supabase read-only + Notion back office, client-designed ontology, Neon Auth, 7 phases. Plan and progress rewritten. |
| 2026-12-02 | Step 4: first-plan code removed (NordHaus Notion map and seed, schema scripts, starter page). Typecheck and lint clean. |
