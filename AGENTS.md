# Agent rules for Anlio AI

Read `docs/mvp-project-plan.md` (the plan) and `docs/progress.md` (what is built) before changing code.

## Code style
- Clean, simple TypeScript. Prefer small functions and clear names over comments.
- Comments: short and few. At most a one- or two-line doc comment where the *why* is not obvious.
  No long explanation blocks, no "Phase N" / plan-step references in code.

## Testing
- Working MVP, not production. Do not write tests for new code.
- Check that the code runs: `npm run typecheck`, `npm run lint`, and run the script once if it needs no network.
- Tests are added only when a bug turns up.

## Conventions
- Never read `process.env` directly; use `getEnv()` from `@/lib/config/env` (add new variables there and to `.env.example`).
- Logs: `logger` with an event name and flat fields; never log message text, keys or tokens.
- Never write to a client's Supabase. Reads use the read-only role and parameterised SQL only.
- Imports use the `@/` alias for `src/`. Scripts live in `scripts/` and run with `tsx`.
- Do not commit; the lead agent reviews and commits.
