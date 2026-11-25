# Progress

Shared working file. The plan is [mvp-project-plan.md](mvp-project-plan.md) and
does not change here — this file records what is actually built, what was
decided along the way, and what is still open.

**Now:** Phase 1 · steps 1–4 done, step 5 next (Supabase mode).

---

## Phase 1 — Foundations and data

> **Goal:** a disposable, erasable session that can hold a business's data and
> answer from the Cognee graph. No agent, no chat, no UI.
>
> **Exit check:** Cognee answers "What did customer X order?" from the NordHaus
> data · the `support` migration applies cleanly to the Supabase test project ·
> one throwaway session deletes to a receipt with zero remaining steps.

| # | Step | State |
| --- | --- | --- |
| 1 | Repo and infrastructure | **done** |
| 2 | Session service on Neon | **done** |
| 3 | Deletion job and hourly sweeper | **done** |
| 4 | Notion mode — concept map and NordHaus seed | **done** |
| 5 | Supabase mode — `support` schema and read-only role | next |
| 6 | Sync into Cognee with typed models | open |
| 7 | Photo and document image set (Should) | open |

Order: 1 → 2 → 3 in sequence; 4 and 5 in parallel after 2; 6 needs 4 and 5.
Step 7 is a *Should* in the plan but Phase 3's `analyze_evidence` and Phase 6's
image red-team tests both depend on it, so it stays inside Phase 1.

### Step 1 — Repo and infrastructure ✅

Next.js 16 + TypeScript + Tailwind + ESLint. One env reader, EU-region
assertion, redacting logger, credential encryption, clients for all four
services, and `npm run check:infra` as the gate.

`check:infra` passes 7/7 against live credentials: EU regions, Neon, Cognee
Cloud, Gemini, Gemini embeddings, Langfuse auth, Langfuse tracing.

### Step 2 — Session service on Neon ✅

Prisma schema and migration for the four tables, the session service, and the
resource register.

- `createSession` inserts the row first, because credential encryption binds
  each secret to the session ID — one transaction, so a session never exists
  with half its credentials.
- `requireUsableSession` is the gate: unknown, expired, `deleting`, `deleted`
  and `deletion_failed` are all refused. Credentials become unreachable the
  moment deletion is requested.
- `registerResource` is an upsert on `(session_id, kind, ref)`, so repeating a
  registration is harmless and a retry cannot create duplicates.
- `requestDeletion` is idempotent and keeps the original `end_reason`.
- `expires_at` defaults to `now() + interval '7 days'` **in the database**, so
  no caller can extend a session's life.
- 27 tests, run against real Neon — a mock could not show that rows survive a
  round trip through Postgres. Each test deletes its own sessions.

### Step 3 — Deletion job and hourly sweeper ✅

The nine ordered steps from the plan, the sweeper, and the worker.

- **One rule shapes the file:** a step may report `skipped` only when a *read*
  proved there was nothing to do — never on a 404, never on an error, never
  because a capability is missing. A step that passes while data remains would
  make the receipt a lie, which is worse than a visible failure.
- Outside services arrive through injected adapters. Notion, uploads and
  checkpoints are not wired yet, so their defaults **throw** — but only if
  something of that kind is actually registered. An empty register is a read,
  so skipping on it is honest.
- Failure stops at the step, records the error and attempt count, and leaves
  the rest `pending`; a resumed run does not redo finished steps. After
  `MAX_ATTEMPTS` the session becomes `deletion_failed`.
- Receipt and session deletion happen in one transaction. A receipt without a
  deleted session, or a deleted session without a receipt, are each a lie of a
  different kind.
- Sweeper claims with `select … for update skip locked`, plus a 5-minute claim
  lease so a worker that dies between claiming and its first recorded step does
  not strand the session.
- `worker/index.ts` runs the sweep hourly via node-cron, with overlap
  protection and graceful shutdown. `npm run sweep` runs one pass and exits.
- 43 tests. **Verified end to end against real services:** a session with a
  real Cognee dataset and a real Langfuse trace deleted to a receipt, with the
  session row, resources, step rows, dataset and traces all gone.

### Step 4 — Notion mode ✅

**Scope change:** OAuth is not part of this step. The NordHaus workspace is
ours and already exists, so Phase 1 uses an internal integration token. OAuth
only matters when a client business connects its own workspace, which is Phase
5's "Connect and Discover". `clientForToken` is already the shape that path
will use. The plan lists OAuth as a Phase 1 Must; this is a deliberate
deviation.

- Notion client paced to 3 req/s with retries on 429 (honouring `Retry-After`),
  5xx and conflicts.
- `NORDHAUS` concept map: the only place in the codebase that names a Notion
  data source or property. `npm run notion:verify` compares it against the live
  workspace and reports every mismatch, because Notion silently ignores an
  unknown property on a create — without the check a renamed field would give
  rows with quietly empty columns instead of an error.
- `npm run seed:nordhaus` — deterministic (seeded faker), idempotent (matched
  on business key), honest (per-concept created/updated counts), with
  `--dry-run` and `--small`.
- **Seeded live:** 50 customers, 20 products, 200 orders, 2 policy versions,
  60 tickets, 112 availability slots. Re-running updates all 332 and creates
  none.
- Two policy versions on purpose: a decision has to cite the version that
  applied at the time, which cannot be tested against one version.
- Notion deletion adapters wired, so `revoke_notion` and `notion_pages` no
  longer throw.
- 48 tests, including page archival against the real workspace.

---

## Decisions

Choices that are not obvious from the code, and why.

| Decision | Why |
| --- | --- |
| Internal integration token for NordHaus, OAuth deferred to Phase 5 | The workspace is ours and exists. OAuth is for a client business connecting its own workspace. Raj's call, and it matches where the plan actually uses it. |
| The SDK's default API version (2025-09-03) | The pinned `2022-06-28` predates data sources. A database's ID and its data source's ID differ here; relations point at the data source and a new page's parent is the data source. |
| `NORDHAUS` is the only place naming Notion databases or properties | A rename becomes one edit plus one failing check, rather than a silent write to nowhere. |
| The seed verifies the schema before writing anything | Notion ignores unknown properties on a create, so seeding against a renamed field would silently produce empty columns and look successful. |
| Page deletion reads state before archiving | Notion refuses to archive an already-archived page with an error, not a 404 — so a retry, which always happens, would fail on a page already in the wanted state. |
| `revokeNotionToken` throws without OAuth credentials | A stored token that cannot be revoked must not pass as done while it stays valid. No session holds one until Phase 5. |
| `@prisma/adapter-pg`, not the Neon HTTP driver | `for update skip locked` only means something inside a real transaction on a real connection. Over HTTP each statement is its own implicit transaction and the lock is released immediately. |
| A 5-minute claim lease (`claimed_at`) | Without it, a `deleting` session with no step rows yet reads as "due" and a second sweeper re-claims it — which is what the concurrency test actually caught, before any locking was involved. |
| Deletion adapters are injected and throw by default | The steps for Notion, uploads and checkpoints cannot work until later phases. Throwing when such a resource exists is the only honest option; silently skipping would leave data behind under a receipt claiming erasure. |
| Cognee deletion resolves name → id and reads back | `DELETE /api/v1/datasets/{id}` takes a UUID, not a name. Absence is decided by the listing, so a 404 is never mistaken for "already gone". |
| The Langfuse step trusts the acknowledged DELETE | Langfuse deletes asynchronously and its read API lags by minutes — a read-back would fail legitimate deletions. Measured: still listed immediately after, gone ~10s later. |
| `sslmode=verify-full` in the connection strings | `pg` warns that `require` is currently an alias for `verify-full` and will weaken in v9. Pinning keeps today's behaviour when that changes. |
| Prisma, not Drizzle | Chosen by Raj mid-step-2. Schema, migration and client swapped before any Drizzle code existed beyond the connection file. |
| Prisma enums rather than the plan's `text` + `check` | Same constraint, but the generated client types it, so an invalid status cannot be written from code. |
| `DIRECT_URL` for migrations | Neon's pooled endpoint is PgBouncer in transaction mode; Migrate needs session-level statements and advisory locks. |
| `prisma.config.ts` reads `process.env` directly | It runs in the CLI, before the app's env module exists. The one documented exception to `getEnv()`. |
| Prisma's auto-installed agent skills removed | `prisma init` writes instruction files from GitHub into `.claude/`, `.windsurf/` and `.agents/`. Not something the repo should carry unasked. |
| Session tests hit real Neon | The claim being tested is that rows survive Postgres — defaults, cascades, enum constraints. A mock would assert our own assumptions back at us. |
| Cognee Cloud, not self-hosted | Chosen by Raj. No container to run; EU workspace. |
| EU regions asserted in code, not a checklist | Region is a one-way door for Neon, Langfuse and Cognee — moving later means recreating the projects. |
| `COGNEE_REGION` declared by hand | A Cognee Cloud tenant host (`tenant-<id>.aws.cognee.ai`) does not name its region, so there is nothing to read. |
| `getEnv()` is the only reader of `process.env` | A missing variable fails at startup instead of mid-request. |
| Credentials encrypted with session ID + field name as AAD | A ciphertext cannot be moved to another row or column and still decrypt. |
| Logger takes an event name plus flat fields | Makes "no message text, keys or tokens in logs" structural rather than a habit. |
| Langfuse SDK v6 | The v3 ingestion endpoint was switched off on Cloud on 19 Nov 2026 and returns 410 for traces. |
| Langfuse checked by a *read*, not a trace write | The SDK swallows its own errors by design, so a failed write still looks like success. |
| Gemini SDK pinned to `v1beta` | It defaults to `v1`, where the 3.x flash family is not exposed and answers 404. |
| `gemini-3-flash-preview` | Lowest version this key can actually call — `gemini-2.5-flash` is closed to new users. A preview model, so expect to move it. |
| Deletion test added to Phase 1's exit check | The plan builds the deletion job in Phase 1 but only tests it in Phase 6 — five phases of resources registered against a job nobody ran. |

---

## Open questions

- ~~**Cognee dataset delete route** unverified.~~ Resolved in step 3: verified
  against the tenant's OpenAPI and round-tripped live. It also exposed two more
  bugs — `/api/v1/add` takes `data`, not `raw_data`, and `/api/v1/search` wants
  `searchType`, not `search_type`.
- **The Langfuse step cannot confirm its own work.** Deletion is asynchronous
  and the read API lags, so the step trusts the acknowledged DELETE. If a
  deletion were silently dropped server-side, nothing here would notice.
- **Embedding dimensions must match** between the Cognee workspace and
  `gemini-embedding-001` (3072 here). Changing it later needs a prune of the
  vector store.
- **`gemini-3-flash-preview` is a preview model** and will be retired. Phase 6's
  golden tests want a pinned stable version.
- **The integration can see two unrelated databases** — "DealPilot Work Items"
  (8 rows) and "People" (2 rows) — which belong to another project in the same
  workspace. They are excluded because the concept map addresses data sources
  by ID rather than taking whatever is visible, but the integration's access is
  wider than this project needs.
- **Notion has no hard delete through the API.** `archived: true` moves a page
  to the workspace trash, which Notion empties after 30 days. That is the
  strongest available action, so the deletion receipt means "trashed", not
  "bytes gone".
- **Per-session Gemini keys are not exercised yet.** Step 1 runs on the platform
  key from the environment; the per-session path (`clientForKey`) first runs in
  Phase 3.

---

## Log

| Date | What |
| --- | --- |
| 2026-11-25 | Repo scaffolded, step 1 built, `check:infra` green 7/7. Langfuse migrated v3 → v6 after finding v3 ingestion dead. Docker/self-hosted Cognee removed in favour of Cognee Cloud. |
| 2026-11-25 | Step 2: Drizzle swapped for Prisma 7, four tables migrated onto Neon, session service and resource register built. 27 tests green. |
| 2026-11-25 | Step 4: Notion client, concept map with live verification, NordHaus seeded (332 rows), Notion deletion adapters wired. 48 tests green. |
| 2026-11-25 | Step 3: deletion job, sweeper and worker. Switched to the pg adapter after the concurrency test exposed that Neon HTTP cannot hold a transaction. Verified a real session deleting Cognee and Langfuse data end to end. 43 tests green. |
