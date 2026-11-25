# Progress

Shared working file. The plan is [mvp-project-plan.md](mvp-project-plan.md) and
does not change here — this file records what is actually built, what was
decided along the way, and what is still open.

**Now:** Phase 1 · steps 1–2 done, step 3 next.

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
| 3 | Deletion job and hourly sweeper | next |
| 4 | Notion mode — OAuth and NordHaus seed | open |
| 5 | Supabase mode — `support` schema and read-only role | open |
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

---

## Decisions

Choices that are not obvious from the code, and why.

| Decision | Why |
| --- | --- |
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

- **Cognee dataset delete route** is unverified. `deleteDataset` guesses
  `DELETE /api/v1/datasets/<name>`; it must be confirmed against the tenant's
  own `/docs` before the deletion job depends on it. A 404 has to fail the step
  loudly, not read as "already gone".
- **Embedding dimensions must match** between the Cognee workspace and
  `gemini-embedding-001` (3072 here). Changing it later needs a prune of the
  vector store.
- **`gemini-3-flash-preview` is a preview model** and will be retired. Phase 6's
  golden tests want a pinned stable version.
- **Per-session Gemini keys are not exercised yet.** Step 1 runs on the platform
  key from the environment; the per-session path (`clientForKey`) first runs in
  Phase 3.

---

## Log

| Date | What |
| --- | --- |
| 2026-11-25 | Repo scaffolded, step 1 built, `check:infra` green 7/7. Langfuse migrated v3 → v6 after finding v3 ingestion dead. Docker/self-hosted Cognee removed in favour of Cognee Cloud. |
| 2026-11-25 | Step 2: Drizzle swapped for Prisma 7, four tables migrated onto Neon, session service and resource register built. 27 tests green. |
