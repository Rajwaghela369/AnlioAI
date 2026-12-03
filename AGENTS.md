# Agent rules for Anlio AI

Read `docs/mvp-project-plan.md` (the plan) and `docs/progress.md` (what is built) before changing code.

## Code style
- Clean, simple TypeScript. Prefer small functions and clear names over comments.
- Comments: short and few. At most a one- or two-line doc comment where the *why* is not obvious.
  No long explanation blocks, no "Phase N" / plan-step references in code.

- Readable formatting: one statement per line, no long one-liners. Run `npx prettier --write <files>` on what you change.

## Testing
- Working MVP, not production. Do not write tests for new code.
- Check that the code runs: `npm run typecheck`, `npm run lint`, and run the script once if it needs no network.
- The owner tests UI flows by hand; don't build test harnesses. Tests are added only when a bug turns up.

## Error handling
- Handle errors at every boundary: route handlers, server actions, scripts, and calls to external services.
- Route handlers return `{ error: string }` with a fitting status (400 bad input, 401/403, 404, 409, 502 for an upstream service, 500 otherwise); validate input with Zod.
- Forms show a short, plain message on failure and keep the user's input; buttons show a pending state.
- Log failures with `logger.error(event, { ... })`; never swallow an error silently, never show stack traces or secrets to users.

## Conventions
- Never read `process.env` directly; use `getEnv()` from `@/lib/config/env` (add new variables there and to `.env.example`).
- Logs: `logger` with an event name and flat fields; never log message text, keys or tokens.
- Cognee: every call takes a connection from `brainFor(workspaceId)` (the business's own Cognee Cloud); never read `COGNEE_*` env outside `platformBrain()`. Only create, change or delete datasets and ontologies we registered as workspace resources.
- Notion: business calls take a client from `notionFor(workspaceId)` (their own integration); `NOTION_*` env is for demo seed scripts only. Work only inside the page they shared.
- Never write to a client's Supabase. Reads use the read-only role and parameterised SQL only.
- `cacheComponents` is on in next.config.ts: never add `export const dynamic`/`revalidate`. Pages that read the session (guards, `auth.getSession`) add `export const instant = false`.
- Imports use the `@/` alias for `src/`. Scripts live in `scripts/` and run with `tsx`.
- Do not commit; the lead agent reviews and commits.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
