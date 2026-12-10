# Anlio AI

**An AI support agent built from your own data.** Working MVP.

🌐 **Live site:** [anlio.ai.raj-waghela.de](https://anlio.ai.raj-waghela.de/)

[![Anlio AI landing page](docs/images/landing.png)](https://anlio.ai.raj-waghela.de/)

A business connects its Supabase database (read-only), its Notion back office
and its own Cognee Cloud brain. An Onboarding Agent helps the owner describe the
business and design how their data fits together. The result is a support agent
that answers customers from their own records, follows the business's rules and
sends anything with consequences to a person in Notion.

> This is a working MVP for testing, not a production system.

## What it does

- **Onboarding by conversation:** connect Supabase, describe the business, shape
  the ontology with the agent, connect Notion and Cognee, build the brain. No
  code changes per business.
- **Customer chat:** answers from the customer's own records, in English or
  German, with image and document checks.
- **People decide outcomes:** refunds, approvals and exceptions become Notion
  requests with a short case brief. When staff finish, the customer is updated
  in chat.
- **Back office agents:** case briefs, weekly insights, feedback and signals
  about questions the agent could not answer.

**Ground rules**

- The client's Supabase is read-only; the agent never moves money or changes
  records.
- Routing and approvals follow fixed decision rules, not the model's choice.
- The customer ID comes from the session, never from the model.
- All services run in the EU.

## Stack

Next.js (App Router) · TypeScript · Neon Postgres + Prisma · Neon Auth ·
LangChain.js with OpenAI · Google Gemini (image checks, embeddings) · Cognee
Cloud · Supabase · Notion · Langfuse · Zod · Render (Frankfurt).

## Getting started

```bash
npm install
cp .env.example .env    # fill it in
npm run gen:key         # writes SESSION_MASTER_KEY
npm run db:deploy       # apply migrations
npm run check:infra     # env, EU regions and service pings
npm run dev             # http://localhost:3000
```

Every variable is explained in [`.env.example`](.env.example). You need Neon (EU),
OpenAI, Gemini and Langfuse keys. Businesses bring their own Notion, Supabase and
Cognee during onboarding.

## Useful scripts

| Command | Does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js app |
| `npm run worker` | Background jobs: request loop, hourly sweep, weekly insights |
| `npm run check:infra` | Validate the environment and ping every service |
| `npm run seed:nordhaus` / `seed:consultancy` | Demo business data (`-- --small` for testing) |
| `npm run typecheck` / `lint` | Checks |
| `npm run db:migrate` / `db:deploy` | Prisma migrations (dev / deploy) |

## Docs

- [docs/mvp-project-plan.md](docs/mvp-project-plan.md): the plan
- [docs/progress.md](docs/progress.md): what is built, decisions and open items
- [AGENTS.md](AGENTS.md): coding conventions

## Notes

- Never read `process.env` directly; use `getEnv()` from `@/lib/config/env`.
- Logs carry no message text, keys or tokens.
- `SESSION_MASTER_KEY` must decode to exactly 32 bytes; use `npm run gen:key`.
- Gemini's model list can advertise models that then fail; check with
  `npm run models -- --probe`.
