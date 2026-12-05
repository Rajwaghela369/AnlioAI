# Progress

Shared working file. The plan is [mvp-project-plan.md](mvp-project-plan.md)
(version 2, 2 Dec 2026). This file records what is actually built, what was
decided along the way, and what is still open.

**Now:** Phase 3b part 3 built (feedback and signals). Next: part 4, nightly learning.
Next: part 6 (Notion and back office).
Built together with Codex (see `AGENTS.md`).

| Phase | State |
| --- | --- |
| 1 · Foundation and data | **done** |
| 2 · Onboarding Agent (backend + frontend) | **next**: planned in 8 parts |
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
| 1 | Infrastructure (env, EU regions, logging, encryption, clients, `check:infra`) | **done** (Supabase included) |
| 2 | Deletion job, sweeper, worker | **done**, adapted to workspaces |
| 3 | Notion client and deletion adapters (back office) | **done**, kept |
| 4 | Cleanup of first-plan code (see below) | **done** |
| 5 | Workspace model replacing the 7-day session model | **done** |
| 6 | Demo business in Supabase (NordHaus in `public`, seeded) | **done** |
| 7 | Read-only role script; encrypted connection string | **done** |
| 8 | Schema discovery | **done** |
| 9 | Ontology format (Zod) + hand-written NordHaus ontology | **done** |
| 10 | Engine: ontology + Supabase → Cognee, memory index, `cognee:ask` | **done** |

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
test now creates throwaway child pages under `NOTION_DEMO_PARENT_PAGE_ID`
(test-only, optional; the suite skips without it).

Outside the code: the old "NordHaus Support System" Notion page (19 databases)
is left untouched until Phase 2 creates a fresh back office; then it can be
archived. The two DealPilot databases should be removed from the integration's
access in Notion's settings.

### What was built under plan v2

**Step 5 — Workspace model.** `src/lib/workspace/`: workspaces belong to an
owner (Neon Auth user ID; null for our demos) and don't expire. Status
`onboarding → active`; credentials are the Supabase read-only URL and the Notion
token, AES-GCM with `workspace:<id>:<field>` as AAD. No per-workspace Gemini key.
The deletion job no longer touches the client's Notion pages; the sweeper deletes
onboardings untouched for 7 days.

**Step 6 — NordHaus in Supabase.** EU project (Frankfurt). `supabase/nordhaus/schema.sql`
(customers, products, orders, order_items, shipments, policies, staff, tickets,
appointments) and `npm run seed:nordhaus [-- --small]` (fixed seed). C-0012 Lena
Fischer has 3 orders; planted stories: 5 damage tickets for NH-BT-200, 5 open
"Can I extend my warranty?" questions, T-0060 "never arrived" vs. a delivered
shipment. Tables are revoked from Supabase's `anon`/`authenticated` roles.

**Step 7 — Read-only access.** `supabase/readonly-role.sql` creates
`anlio_readonly` (SELECT only, read-only transactions, 10s timeout) and a
select-only RLS policy per table (Supabase enables RLS on new tables).
`npm run setup:nordhaus` applies it with a fresh password, stores the URL
encrypted on the NordHaus workspace, and stores ontology v1. Re-run it after
re-seeding. Verified: reads work, INSERT/DELETE/CREATE are refused.

**Step 8 — Schema discovery.** `src/lib/supabase/discovery.ts`, `npm run discover
-- --workspace <id>`: tables, columns, keys, foreign keys, value lists from check
constraints, comments, masked samples.

**Step 9 — Ontology format.** `src/lib/ontology/schema.ts` (types with core roles,
fields with privacy `normal | personal | sensitive`, relations as foreign keys;
Customer and Subject required; locked types refused), `nordhaus.ts` (9 types,
10 relations), `check.ts` (ontology vs. live schema).

**Step 10 — The engine.** `src/lib/engine/`: `read.ts` selects only ontology
columns (sensitive never read); `render.ts` turns each record into a dated
document (source, observed date, ontology version, customer) and folds role-less
types (order items, shipments) into their parent; personal fields stay out of
the brain. `sync.ts` adds new or changed documents with `add_text`, one call per
node set (`customers` + `cust:<code>`, `organization`, `knowledge`), and records
record → Cognee data ID in the Neon memory index (`memory_records`); ontologies
are stored per version in `workspace_ontologies`. `npm run brain:build
[-- --sync-only]`, `npm run cognee:ask -- "<question>" [--customer C-0012]`.

Exit check on `--small` data (74 documents, one cognify run):
`cognee:ask "What did customer C-0012 order?" --customer C-0012` → all three
orders (NH-10001, NH-10002, NH-10003) and their five products. Without the
customer scope one order was missed, which is why recall is always scoped to
the session's customer. The planted delivery contradiction is also recalled.

Known gap: a changed record is re-added, but its old Cognee document is not yet
removed (incremental sync is Phase 3b).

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

## Phase 2 — Onboarding Agent (backend + frontend)

> **Goal:** a business owner sets up their own support brain by chat: Supabase,
> ontology, Notion back office, no code changes.
>
> **Done when:** NordHaus (new back office) and the consultancy (existing back
> office mapped) are both onboarded through the UI, and both brains answer
> questions about their own data.

**How we build it:** part by part in flow order, backend and frontend together.
For each part: define the contract (route, Zod shapes, what Neon stores) → I build
the backend while Codex builds the screen → connect, click through once, commit.

| Part | What | State |
| --- | --- | --- |
| 0 | Base and demo data | **built**, to be tried by Raj |
| 1 | Login | **built**, to be tried by Raj |
| 2 | Connect Supabase | **built**, to be tried by Raj |
| 3 | Describe the business | **built**, to be tried by Raj |
| 4 | Ontology Designer | **built**: 4a and 4b tried by Raj; 4c Cognee compile built (used and judged in part 5) |
| 5 | Preview the brain | **removed** 2026-12-04 (one complete build instead) |
| 6 | Notion and back office | **built**, to be tried by Raj |
| 7 | Review, build, ready | **built**, to be tried by Raj |

### Part 0 — Base and demo data
- [x] shadcn/ui set up; app layout; onboarding shell with the step bar (`src/app/(app)`, `src/components/onboarding/step-bar.tsx`)
- [x] Neon: onboarding state per workspace (`onboarding_states`; `src/lib/onboarding/state.ts`); saving also refreshes the workspace's `updated_at` for the sweeper
- [x] Route guard: `src/lib/onboarding/guard.ts` (`requireOnboarding`, `requireActiveWorkspace`); steps can't be skipped ahead
- [x] Consultancy demo "Horizon Study Abroad" in its own Supabase (London, `eu-west-2`): `npm run seed:consultancy [-- --small]`; S-0007 Amira Haddad; no scholarship FAQ but 8 notes asking about scholarships; 2 rejected documents
- [x] "Support Tickets" in Notion under the demo page (`npm run setup:consultancy-notion`, re-runnable): fields named unlike our contract (Ticket, Ticket state, Topic, Student ID, Handled by, Amount (€), Opened, Resolution), 5 sample tickets

### Part 1 — Login
- [x] Neon Auth enabled (Frankfurt); `@neondatabase/auth` with `src/lib/auth/server.ts`, `/api/auth/[...path]`, `src/proxy.ts` protecting `/onboarding` and `/home`
- [x] Sign up, sign in, sign out, forgot / reset password (`src/app/(auth)`), Zod validation, plain error messages, pending states
- [x] First visit to onboarding creates the owner's workspace (`src/lib/workspace/owner.ts`)

### Part 2 — Connect Supabase
- [x] Screen: instructions + the read-only SQL script to copy (password per workspace, derived, never stored); paste the connection string (`src/components/onboarding/connect-supabase-step.tsx`)
- [x] Check: pooler URI with `anlio_readonly.<ref>`, EU region, read-only proven by privileges (no superuser/bypass RLS, no CREATE, no write grants, read-only default; we never try a write), `public` only, ≤ 25 tables (`src/lib/supabase/connection-string.ts`, `access-check.ts`)
- [x] Store encrypted; run discovery; show the tables found; tables that look empty become warnings
- [x] Automatic column flags from column names (`column-flags.ts`; samples not read), owner can change them; saved to the `supabase` draft, then on to Describe your business

### Part 3 — Describe the business
- [x] Text box or PDF upload (PDF → text with `unpdf`, ≤ 5 MB, not stored; scanned PDFs refused with a plain message)
- [x] AI drafts summary, rule sentences and business pack with LangChain `createAgent` + `responseFormat` (Zod, `toolStrategy` retries a malformed answer); Gemini on the platform key; traced to Langfuse with the workspace as session (`src/instrumentation.ts`, `src/lib/agents/model.ts`, `brief-agent.ts`)
- [x] Owner edits and confirms each; saved as the `brief` draft, then on to Design the ontology

### Part 4 — Ontology Designer
- [x] First draft (4a): structure from the database in code (`ontology/skeleton.ts`), names/roles/descriptions from one AI call (`draft-agent.ts`), merged so the AI cannot add tables or columns (`merge.ts`), checked in plain words (`validate.ts`); React Flow + dagre diagram with privacy markers
- [x] Designer agent (4b) with tools only (`ontology/edit.ts` + `designer-agent.ts`): rename/add/remove type, role, description, add/remove/rename field, privacy, add/remove/rename link, business; refused edits come back as "Not done"; step-1 sensitive flags cannot be lowered
- [x] Chat screen + live React Flow diagram; undo (20 versions; recreate is undoable too)
- [x] Validation errors shown in plain words; limit ≤ 15 types; step-1 sensitive flags must stay sensitive
- [x] Compile for Cognee (4c, `ontology/compile-cognee.ts`): the map as OWL/Turtle (uploaded with `POST /api/v1/ontologies`) plus an extraction prompt naming our types and links; Cognee Cloud refuses custom `graphModel` schemas (400 "not supported by Cloud"), so none is sent. Only normal fields go in. `npm run ontology:compile -- <workspaceId>` writes both to `.tmp/cognee/`

### Part 4½ — Connect your brain
- [x] Each business connects its own Cognee Cloud (URL + API key; `https://….cognee.ai` only). Checked by listing datasets and a tiny ontology upload/delete (no AI credits); stored encrypted (`cognee_connection`). Every Cognee call takes a connection from `brainFor(workspaceId)`; the deletion job deletes our datasets in their tenant before wiping keys. Server `COGNEE_*` vars are optional (check:infra only); `COGNEE_TENANT_ID` is gone

### Part 5 — Preview the brain (removed 2026-12-04; kept for history)
- [x] ~25 connected sample records (3 customers, their records, what they point to; `engine/read.ts` readSample) into one temporary dataset built with the owner's map (ontology file + extraction prompt); dataset and ontology registered as resources (new kind `cognee_ontology`). Built after the response with `after()`; the screen polls
- [x] "Ask your brain": questions to the test brain, example questions from the sample. (The default-extraction comparison was dropped on 2026-12-03: the map is always used.)
- [x] Test dataset and ontology deleted on Continue (best effort; leftovers stay registered for workspace deletion)

### Part 6 — Notion and back office
- [x] 6a Connect Notion: the owner's own internal integration (secret + one shared page), checked (key, page shared, can write) and stored encrypted; no OAuth, no Notion env for clients. Calls go through `notionFor(workspaceId)`; deletion forgets the key (internal keys cannot be revoked by API)
- [x] 6b Discovery of the databases inside the shared page (titles, field names and options; never rows)
- [x] Back-office contract v1 in code (`src/lib/backoffice/contract.ts`: Requests, Decisions, Staff & Roles, Decision Rules + Reports page)
- [x] Create from template, or map existing databases: one small AI call suggests, code checks every pick, the owner confirms with dropdowns; missing fields and status values are added only when ticked; never renamed or deleted. "Change setup" trashes only what we created
- [x] Staff & Roles filled in by the owner and written straight to Notion (Neon keeps counts and row IDs only); kept rule sentences written to Decision Rules; saving again replaces the rows
- [x] Back-office adapter (`backOfficeFor`): create/read/remove a request, re-checks the mapping on every write

### Part 7 — Review, build, ready
- [x] Review screen (`review-step.ts`): connections, map, back office, business pack, record count; approval blocked while a step is missing or the map is invalid
- [x] Approve saves the map as a `WorkspaceOntology` version (new only if changed) and starts the build with `after()`
- [x] Build (`build-step.ts`): incremental sync with progress, then cognify with the owner's ontology file and prompt; plain errors; retry skips records already added; a build stuck > 25 min counts as failed
- [x] Ask your brain: the real brain's answer streamed (Cognee recall `stream: true`); questions and answers not stored
- [x] Go live: example questions cleared, workspace `active`, on to `/home`
- [x] Designer chat reply streamed (NDJSON: text, change, done, error)
- [x] Exit check: Raj onboarded the consultancy through the UI (298 records, built in ~3 min), asked the brain, went live

**Needed from you along the way:** the second Supabase project (part 0), enabling
Neon Auth (part 1).

---

## Phase 3a — Front-line and the request loop

| Part | What | State |
| --- | --- | --- |
| 1 | Chat tables in Neon | **built** |
| 2 | Rules from Notion, rule agent, `verify()`, Priority | **built**, to be tried by Raj |
| 3 | Front-line agent (LangGraph: route → respond → check → save) | **built** (backend + routes) |
| 4 | Customer chat screen, persona picker, decision inspector | **built** |
| 5 | Human requests and Case Brief | **built** |
| 6 | Request loop (worker) | **built** |
| 7 | Insights Analyst | **built** |
| 8 | Check on NordHaus, then Raj on the consultancy | **done** |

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
| Platform Gemini key only; no per-workspace key | Owners are logged in and the platform pays |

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
- **Cognee ontology upload** (`/api/v1/ontologies`), `graphModel`, and the
  `improve`, `conflicts`, `remember/entry` routes are not yet used. The first
  brain was built with Cognee's default extraction and answered correctly.
- **Cognify status:** `/api/v1/datasets/status?dataset=<id>` without a pipeline
  filter answers `{ <datasetId>: <status> }`; the pipeline name is undocumented.
- **Gemini cost of a full brain build** (376 documents on default data) not
  yet measured; the small build (74 documents) finished within a minute.
- **The Langfuse deletion step cannot confirm its own work** (asynchronous
  deletion, lagging read API).
- **Embedding dimensions** must match between the Cognee workspace and
  `gemini-embedding-001` (3072); changing it later needs a prune.
- **`gemini-3-flash-preview` is a preview model** and will be retired.
- **Notion has no hard delete through the API**; archiving moves pages to the
  trash, emptied after 30 days.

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
| 2026-12-02 | Steps 5–9: workspace model (migration `workspace_model`), NordHaus in Supabase, read-only role with RLS policies, discovery, ontology format. Platform Gemini key only. |
| 2026-12-02 | Step 10: engine, memory index, `brain:build`, `cognee:ask`. Exit check passes on small data. Supabase added to `check:infra` (8/8). **Phase 1 done.** |
| 2026-12-02 | Phase 2 planned in 8 parts, backend and frontend together. Added: Cognee compile, business pack, review screen, consultancy demo data, preview cleanup, scope limits. |
| 2026-12-02 | Phase 2 parts 0–1: shadcn/ui, onboarding state and guard, consultancy demo (Supabase + Notion), Neon Auth login and password reset. Prettier added. Raj tests the major flows himself. |
| 2026-12-02 | Phase 2 part 2: Connect Supabase (URI checks, read-only proof by privileges, discovery, column flags, routes with `{ error }` handling). |
| 2026-12-02 | Phase 2 part 3: Describe your business (PDF text, LangChain `createAgent` with structured output, Langfuse tracing in the Next app). |
| 2026-12-02 | Agents switched from Gemini to OpenAI (`gpt-5.4-mini`, Responses API, low reasoning) through LangChain: `gemini-3-flash-preview` answered 503 or not at all in about half the runs; OpenAI drafts the brief in ~4 s. No-credit errors fail fast (`quota_exhausted`). |
| 2026-12-02 | Phase 2 part 4a: ontology first draft (database structure in code, AI names/roles only, merged and validated) and diagram. Shared `structuredAgent` runner for one-shot structured AI calls. |
| 2026-12-02 | Phase 2 part 4b: designer chat agent editing the ontology only through checked edit functions, undo history, chat kept in the draft. Shared `withRetries` for agent runs. |
| 2026-12-03 | Phase 2 part 4c: ontology compiled for Cognee (graphModel JSON Schema + Turtle) on Continue; diagram light canvas for dark mode. |
| 2026-12-03 | Phase 2 part 5: Preview the brain (two test brains, side-by-side answers, owner's choice, cleanup). Cognee Cloud refuses custom graph models, so the compiled form is now ontology file + extraction prompt (checked live on one document). |
| 2026-12-03 | Preview simplified to one test brain built with the owner's map; the default brain, comparison and choice are removed. |
| 2026-12-03 | Own Cognee per business: new step Connect your brain, per-workspace Cognee connection, deletion order cognee → keys. Our Cognee tenant wiped (NordHaus brain and default_dataset; NordHaus memory index cleared). |
| 2026-12-03 | Part 6a: Connect Notion with the business's own internal integration and one shared page; new step Set up back office; Notion OAuth settings and the revoke deletion step removed. |
| 2026-12-03 | Part 6 complete: Set up back office (discover, create or map with AI suggestion + owner check, staff and rules to Notion, adapter). Tested on throwaway Notion pages, then trashed. |
| 2026-12-04 | Preview removed: onboarding builds the complete brain once, after Review. Part 7 built: Review and approve, Build (incremental sync + cognify with the owner's ontology, progress, retry), streamed "Ask your brain", Go live. Designer chat reply streamed. Tested on 40 NordHaus records (built in 49 s), then cleaned up. |
| 2026-12-04 | Phase 2 done: the consultancy onboarded end to end by Raj (Review → build 298 records → ask → Go live → business home). |
| 2026-12-04 | Phase 3a parts 1–2: chat tables (conversations, messages, agent_events); decisions read rules and staff live from Notion, a rule agent proposes and `verify()` checks it (floor: a person always handles actions); Priority field; Business home lists the rules. Tested on Raj's 15 rules (read only) and a throwaway Requests database. |
| 2026-12-04 | Phase 3a part 3: front-line agent as a LangGraph graph (route → hand over or respond with tools → promise check → save), custom tools on Supabase (scoped to the persona, normal fields, links as codes), the brain (recall scoped to the customer: checked that another student's data is not returned), Notion (own requests, start_request through the decision path). Tested on 6 turns as S-0007; test requests trashed. First reply on lookups takes 9–18 s (to speed up later). |
| 2026-12-04 | Phase 3a part 4: /chat screen (persona picker, streamed replies, team updates by polling, "What happened" inspector), Home/Customer chat nav. Front-line speed-ups: one DB connection per turn, rules warmed on chat start, profile in the prompt. Browser-tested as S-0007; test request trashed. |
| 2026-12-04 | Phase 3a part 5: Case Brief. After a turn that creates a request, a brief is written into the Notion request page in the background (summary, facts picked by key with values filled by code, decision, what the customer was told, next step, open questions). It reads the customer's own records and the active rules. agent_events gained facts + briefed_at (migration applied with deploy; the chat_tables migration checksum differs, so `migrate dev` wants a reset: do not reset). Tested as S-0007; brief on the page ~5 s after the reply; test request trashed. |
| 2026-12-04 | Phase 3a part 6: request loop in the worker (every minute). A request set to Approved/Rejected/Done is claimed once (agent_events.closed_at), gets a Decisions row, an "Update from the team" message in the chat (fixed wording + the outcome note) and a brain memory tagged to the customer (add + background cognify). Trashed requests close silently. Briefs that failed are retried after 2 min. Tested on one request (Approved): one close, no repeat; test request, decision row and chat removed; one test memory tagged TEST-0000 stays in the brain. |
| 2026-12-04 | Phase 3a part 7: Insights Analyst. Weekly (worker, Mondays 07:00, workspaces with chats) and from an Insights card on Business home. Numbers counted in code (chats, case types, requests, hand-overs, safety defaults, time to close, rules used, failed lookups); the AI adds themes, observations and suggestions in words only. Report goes to a page under their Notion Reports; a short note goes to the brain under node set `insights` (not recalled in customer chats). insight_reports table; a second report within 10 min is refused. Tested on Raj's week (3 chats); report trashed. |
| 2026-12-05 | Phase 3a part 8: check on the consultancy (S-0007): application status, package question, urgent visa hand-over with brief, refund pressure, another student's data, injection, and the full loop through the live worker (Approved → chat update in 15 s, Decisions row, follow-up answer). Fixes: records and public records read before the turn (status 12.6→4.1 s, package question 13.9→2.1 s to first word), router runs during preparation, links shown by code or name (PLUS, not 2), promise check ignores negated sentences, a safe reply that matches a started request, staff decisions may be reported, worker runs time-limited so a run hung by sleep cannot block the loop. Scenarios 1–4 need NordHaus onboarded; image check, email, preference memory and the Steward are 3b/4. |
| 2026-12-05 | Phase 3b part 1: router knows all 7 case types (qualify, schedule → Appointment request, problem → complaint) and the message language; playbooks and tool allow-lists for each; fixed texts (hand-over, safe replies, team update) in English and German; the whole reply in one language (greeting translated, name placeholders dropped); chats over 12 messages get a rolling summary of older messages (background, every 10 messages). Request type Appointment added to the contract (Notion adds the select option on first write). Tested as S-0007: qualify, schedule, problem (urgent), German status/qualify/hand-over, a 26-message chat recalling its first message. |
| 2026-12-05 | Phase 3b part 2: customers can attach one image (JPG/PNG/WebP, up to 5 MB) to a message. The image is re-encoded (all metadata such as location dropped), checked by Gemini (kind, damage visible, document type and completeness, problems, confidence) and then not kept anywhere; only the check result is used (prompt `<data name="image check">`, `image.*` facts for the decision and request, the inspector). Unreadable or low-confidence (< 0.6) checks go to a person with a fixed EN/DE text. Gemini 503/429 is retried twice, then treated as unclear. `messages.has_image` marks such messages. Tested as S-0007: cut-off IELTS form (incomplete, problems listed), complete bank statement, blurred photo (hand-over request). |
| 2026-12-05 | Phase 3b part 3: thumbs up/down under every agent reply (down asks for a reason: wrong information, didn't answer, not helpful, tone or language, something else, plus an optional note); stored on the message, changeable. New `signals` table (workspace, kind, general topic, case type, chat, reviewed) as evidence for the Ontology Steward: a thumbs-down adds a `thumbs_down` signal (removed again if changed to up); the agent's new `note_missing_info` tool adds a `missing_info` signal (1-3 English words, once per topic and chat) when records, rules and the brain don't cover a question. `agent_events.message_id` links a turn to its reply. Weekly Insights adds the feedback counts and "questions the agent could not answer". German replies translate the greeting and use Sie. Unknown values and source schema changes become signals with the incremental sync (part 4). Tested: scholarship question (scenario 8) -> `scholarships`, German housing question -> `housing`, a normal question -> none; down -> up swap; another workspace's chat -> 404. |
