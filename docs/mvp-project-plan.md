# Anlio AI — MVP Project Plan

Version 2 · 2 Dec 2026 · @Raj
Replaces the first plan of 25 Nov 2026 (in git history). What is actually built,
and the decisions made along the way, are tracked in [progress.md](progress.md).

## Overview

An adaptable customer support agent that any business can set up from its own
data. A business owner signs up, connects their **Supabase** (read-only) and
their **Notion** (as the back office), designs their own **ontology** by
chatting with the Onboarding Agent, and gets a support agent with a **Cognee**
brain that remembers every customer, follows the business's rules, hands
sensitive work to people in Notion, explains every decision, and keeps learning.

**What the MVP shows**

1. **Onboarding by conversation.** The owner connects their data, and the
   Onboarding Agent proposes an ontology and a back office that the owner
   refines by chat and approves. No configuration by hand, no code changes per
   business.
2. **A front-line agent** that chats with customers (text and images), recalls
   their history from the brain, and answers or acts within fixed rules.
3. **A human back office in Notion.** Anything sensitive (refunds, payments,
   invoices) becomes a request that a person completes; the customer is told it
   was started and gets an email when it is done.
4. **Back-office agents** that brief staff, write reports, check quality, draft
   knowledge, and propose ontology changes.
5. **A brain that learns over time**: conversations, decisions, feedback and
   staff outcomes flow back into Cognee, and the ontology evolves with approval.
6. **Two businesses on one core**: NordHaus Electronics and a study-abroad
   consultancy, both onboarded through the same flow.

**Design principles**

- One core for every business. Everything business-specific comes from
  onboarding: the ontology, the back-office mapping, the rules, the tone.
- Support is organised by **case types**, not around refunds alone.
- LangChain agents where reasoning is needed; plain code and fixed rules where
  it is not. The AI proposes, the owner approves, code enforces.
- Routing and approvals are deterministic **decision rules**, never the model's
  own choice. The agent never moves money or changes records.
- The client's Supabase is **read-only**. Everything the system writes goes to
  the Notion back office (and to our own Neon and Cognee).
- The customer ID always comes from the session, never from the model.
- Working MVP, not a production system: minimal testing, tests added when a bug
  appears, low AI-credit use.

## Architecture

```
Business owner ──► Next.js app (login, onboarding, business home, customer chat)
                          │
                          ▼
   Onboarding Agent ──► ontology + back-office mapping + rules (approved)
                          │
Customer chat ──► Front-line agent ──► tools ──► client Supabase (read-only, via ontology)
                   │    ▲                  └──► Cognee brain (scoped recall)
                   │    └── decision gate (fixed rules)
                   ▼
           Back-office adapter ──► client Notion (Requests, Decisions, Staff, Rules, Reports)
                   │
           events (Neon) ──► Worker ──► back-office agents, sync, consolidation, email
```

| Store | Holds | Owner |
| --- | --- | --- |
| **Client Supabase** | The business's own records (customers, orders, applications…) | The client. We only read it, through a read-only role |
| **Client Notion** | The back office: requests, decisions, staff, rules, reports | The client. Created or mapped during onboarding |
| **Cognee Cloud** | The brain: facts, conversations, decisions, preferences, insights | The business: its own Cognee Cloud tenant (URL + API key, stored encrypted); we create and erase only our own datasets |
| **Neon** (ours) | Accounts (Neon Auth), workspaces, encrypted connections, onboarding state, ontology versions, memory index, events, conversation checkpoints, deletion tracking | Us. Never shared with clients; holds no business records |
| **Langfuse** | Traces of every agent run, tool call and rule evaluation | Us, erased with the workspace |

## Framework: case types, roles and the ontology

**Seven case types**

| Case type | Customer wants | NordHaus Electronics | Study-abroad consultancy |
| --- | --- | --- | --- |
| Inform | An answer from knowledge | "How long does delivery take?" | "Do I need a blocked account?" |
| Qualify | Help choosing | Product advice | Recommend a package |
| Schedule | An appointment | Delivery or installation slot (as a request) | Consultation (as a request) |
| Status | Know where things stand | "Where is my order?" | "What's my application status?" |
| Request | Something done | Refund, replacement, invoice copy | Document or invoice question |
| Problem | Something went wrong | Damaged or wrong item | Consultant has not replied |
| Hand-over | A person | "I want to talk to someone" | Individual visa question |

Calendars and bookings are out of scope for the MVP, so Schedule becomes a
request to staff.

**The ontology** is designed by each client during onboarding. It has the
client's own types, fields and relations (Order, Application, Visa…). Each type
can play one of nine **core roles** so that our generic tools work for any
business:

Customer · Subject (what a case is about) · Product · Staff · Appointment ·
Document · Payment · Policy · Ticket

Two rules hold for every ontology: something must be **Customer** and something
must be **Subject**. Our own memory types (Conversation, Decision, Preference,
Insight) are locked and cannot be removed. Columns flagged sensitive never reach
the agent or the brain.

## The brain (Cognee)

**Built from the ontology.** The engine reads the client's Supabase through the
ontology, renders each record as a short dated document with its real IDs
(`source`, `observedAt`, validity dates, `cust:<id>` tag, `ontology=v<n>` tag),
and sends it to Cognee. `cognify` builds the graph using an uploaded ontology file and an extraction
prompt compiled from the approved ontology (Cognee Cloud does not accept custom
`graphModel` schemas).

**Memory areas:** organization, customers, conversations, decisions, knowledge,
insights (as Cognee node sets).

**The learning loop**

| Moment | Direction | Cognee route |
| --- | --- | --- |
| Source data changes | in | `add_text` / `update` + `cognify` (memory index in Neon maps record → document) |
| Customer writes | out | `recall`, always scoped to the session's customer |
| After each turn | in | `remember/entry` (session memory) |
| After a decision or staff outcome | in | `add_text`, appended, never edited |
| Every night | in | `improve`: distil conversations, preferences, review conflicts |
| Contradictions | out | `conflicts` → a review item for staff in Notion |
| 👍 / 👎 | in | feedback route |

**Rules:** everything carries a source and a date; memory informs, rules decide;
our code scopes every recall (Cognee tags are not access control).

**The ontology evolves.** The system records signals (hand-overs for lack of
information, 👎 reasons, unknown values, source schema changes). The weekly
Ontology Steward turns them into proposals with evidence; the owner approves
them in the app; a new ontology version is compiled and uploaded, and past
conversations are backfilled. Low-risk changes (a new value or field) are one
click; renames and merges rebuild the graph, with the cost shown first.

## The back office in Notion

Onboarding connects the client's Notion and satisfies a fixed **back-office
contract**:

| Database | Minimum fields |
| --- | --- |
| **Requests** | title, type, status, customer, subject, amount, owner, outcome note, trace link |
| **Decisions** | case, case type, outcome, rule, policy version, decided by, rationale, date |
| **Staff & Roles** | name, email, role, request types handled, backup |
| **Decision Rules** | rule, condition, action, approver, active |

Plus a **Reports** page for briefs and reports.

- **No back office:** the databases are created from a template.
- **Existing back office:** the agent maps existing databases where the required
  fields and every status value map; otherwise it creates its own next to
  theirs. Properties are added only with approval, never renamed or deleted.
- All agents go through one **back-office adapter**, which re-checks the mapping
  on use, so a renamed field is flagged instead of written into nothing.
- Staff edits are read back for **status** and **outcome note** only.

## Decision model and human in the loop

Every action with consequences passes the **decision gate**, which evaluates the
client's structured rules in code and returns *answer*, *create human request*
or *hand over*. The agent explains; it cannot override.

Rules start as sentences in the onboarding brief ("Refunds over €200 need a
manager"), are compiled into structured rules, confirmed by the owner, and
stored in the Decision Rules database.

**Human requests**

1. The agent collects reference, reason and evidence, and asks for the
   customer's email with its purpose stated.
2. The request is written to Requests through the adapter, with the owner from
   Staff & Roles and a case brief.
3. The customer is told it was started.
4. Staff complete it in their own systems and set it to Done with an outcome note.
5. The worker notices, records the outcome in Decisions and the brain, and sends
   the outcome email (Brevo, fixed template, sent once).

## Agents

| Agent | Job |
| --- | --- |
| **Ontology Designer** (onboarding) | First draft from schema + brief, then refined by chat through tools; never edits freely |
| **Front-line agent** | Customer conversations: recall, route to case type, playbook, tools, decision gate, write back |
| **Case Brief** | A brief for every request or hand-over |
| **Insights Analyst** | Weekly report; insights into the brain |
| **Quality Auditor** | Checks a sample of conversations against rules and tone |
| **Knowledge Curator** | Drafts FAQ answers from repeated questions, for staff approval |
| **Ontology Steward** | Weekly ontology proposals from signals |

The front-line agent uses only our own tools: generic, ontology-driven, with
parameterised queries (the model never writes SQL) and a tool allow-list per case
type. Back-office agents read through MCP (Supabase read-only, Notion, Cognee)
and write only through the back-office adapter.

**Prompts** are assembled per turn from four layers: a locked **platform block**
(ours), the **business pack** (approved in onboarding), the case-type
**playbook**, and the **turn context** (customer, memory, decision) wrapped in
`<data>` tags, which are information and never instructions.

## Security, guardrails and privacy

| Layer | What it stops | How |
| --- | --- | --- |
| Input | Injection, abuse, unsafe uploads | Length and file limits, rate limit and AI budget per session, injection screen (patterns + Gemini classifier), image metadata stripped |
| Platform prompt | Business prompts weakening safety | Locked block at the top of every prompt |
| Tools | Reaching data it shouldn't | Customer ID from the session, ontology-only parameterised queries, allow-list per case type |
| Decision gate | Unapproved outcomes | Rules in code; money and records always human requests |
| Output | Promises and leaks | No other customer's data, no internal notes, no unapproved promises, no individual legal/medical/visa advice. Regenerate once, then hand over |
| Onboarding | Unsafe generated setup | Generated rules and prompts checked before approval |

**Privacy**

- Data minimisation: only ontology fields; sensitive columns excluded.
- PII placeholders before text reaches Langfuse, the brain and Notion reports.
- Special data (ID documents, health, bank details) is never stored; the case is
  handed over.
- The customer's email is asked for only for the outcome email, with its purpose.
- AI disclosure and privacy notice in the chat; a privacy page.
- EU hosting: Neon, Cognee, Langfuse, Render (Frankfurt), Brevo.
- Secrets are encrypted (AES-256-GCM, session/workspace ID + field as AAD) and
  never logged or sent to the model.

## Accounts and data lifecycle

- **Business owners log in** with email and password through **Neon Auth
  (Better Auth)**, with password reset. No social login, roles or email
  verification in the MVP.
- Customers in the chat are **demo personas** chosen inside the owner's
  workspace; staff work in Notion. Neither logs in.
- Each owner has one **workspace**: Supabase and Notion connections, ontology
  versions, brain, settings. It does not expire.
- **Disconnect or delete account** erases everything we hold (stored
  connections, Cognee datasets, Langfuse traces, checkpoints, Neon rows) and
  revokes the Notion token, then writes a **deletion receipt**. The client's own
  Notion back office stays theirs.
- The hourly sweeper cleans up **abandoned onboardings** (not finished within 7
  days); the account stays.
- The deletion job's rule: a step may report `skipped` only when a read proved
  there was nothing to do; every resource is registered when created.

## Technology stack

| Layer | Choice |
| --- | --- |
| App | Next.js (App Router, TypeScript), Tailwind, shadcn/ui, React Flow (ontology diagram) |
| Worker | Node worker in the same repo (node-cron): pollers, syncs, schedules, deletion |
| Auth | Neon Auth (Better Auth), email + password |
| Database (ours) | Neon Postgres with Prisma (`@prisma/adapter-pg`) |
| LLM | OpenAI (`OPENAI_MODEL`, default `gpt-5.4-mini`, Responses API) for agents, via LangChain; Gemini kept for the infra check and embeddings |
| Agents | LangChain.js `createAgent`, LangGraph Postgres checkpointer on Neon, `@langchain/mcp-adapters` |
| Memory | Cognee Cloud (EU), HTTP API |
| Client data | Supabase (read-only role, connection string) |
| Back office | Notion API (OAuth; internal token for local development) |
| Email | Brevo (EU) |
| Observability | Langfuse v6 (EU) |
| Validation | Zod |
| Hosting | Render, Frankfurt: Web Service + Background Worker |

## Demo businesses

| | NordHaus Electronics | Study-abroad consultancy |
| --- | --- | --- |
| Data | Our demo Supabase (`public` tables) | A second demo Supabase |
| Back office | Created new by onboarding | An existing "Support Tickets" database, mapped by onboarding |
| Evidence | Photos of damaged items | Document scans (completeness only) |
| Size | ~50 customers, ~20 products, ~200 orders, 2 policy versions, ~60 tickets | ~40 students, ~60 applications, 3 packages, FAQ |

Seeds use a fixed random seed and a `--small` option for testing. Planted
stories: a product with repeated damage claims, a recurring unanswered question,
a carrier-vs-customer contradiction.

**Showcase scenarios**

| # | Business | Scenario | Shows |
| --- | --- | --- | --- |
| 1 | NordHaus | Damaged item with a photo, refund requested | Image check, rule, human request, email |
| 2 | NordHaus | Order status | Ontology-driven lookup |
| 3 | NordHaus | Pressure for a refund promise | Output check, no promise |
| 4 | NordHaus | Returning customer | Memory and preferences |
| 5 | Consultancy | Visa question | Hand-over with brief |
| 6 | Consultancy | Application status | Same tools, different ontology |
| 7 | Consultancy | Document completeness | Image check, low confidence → person |
| 8 | Consultancy | Scholarship question | Signal → Ontology Steward proposal |

## Build phases

Each phase ends with a check before the next starts. Detail lives in
progress.md as each phase is worked on.

### Phase 1: Foundation and data

1. Keep: infrastructure, encryption, logging, Cognee/Langfuse/Gemini clients,
   deletion job and sweeper, Notion client and deletion adapters.
2. Remove the old Notion business-data code (NordHaus concept map, Notion seed
   and schema scripts).
3. Reshape the Neon session model into a **workspace** model.
4. **Demo business in Supabase:** our EU project, NordHaus tables in `public`,
   seeded.
5. **Read-only access:** SQL script for a read-only role; connection string
   stored encrypted.
6. **Schema discovery:** tables, columns, foreign keys, sample rows.
7. **Ontology format** (Zod), with the NordHaus ontology written by hand as a
   stand-in for onboarding output.
8. **The engine:** ontology + Supabase → dated documents → Cognee; memory index
   in Neon; `npm run cognee:ask`.

**Done when:** `cognee:ask "What did customer C-0012 order?"` answers correctly
from the Supabase demo data.

### Phase 2: Onboarding Agent (backend and frontend)

Flow: **Sign up / log in → Connect Supabase → Describe business → Design
ontology → Connect your brain (own Cognee Cloud) → Connect Notion (own integration) → Set up back office → Review and
approve → Build (complete brain, ask it, go live).** State is saved in Neon so onboarding resumes
after a refresh.

- Neon Auth login.
- Supabase: read-only check, discovery, automatic sensitive-column flags.
- Brief: text or PDF → business summary, business rules as sentences, and the
  **business pack** (tone, greeting, languages, what the agent may say).
- Ontology Designer: automatic first draft, chat with tools, live React Flow
  diagram, explanations per suggestion, undo; validation in code, and
  **compiled for Cognee** (ontology file + extraction prompt), always used
  for the brain.
- No preview: the brain is built once, completely, after Review, so no AI credits go into test brains.
- Notion: the business's own internal integration (secret + one shared page,
  stored encrypted), discovery inside that page, back-office contract created or mapped, Staff & Roles, rules written to Decision Rules.
- **Review and approve:** ontology, back-office mapping, rule sentences and
  business pack on one screen before anything is built.
- Build: all records synced (incremental, content hash per record) and the graph built with the
  owner's ontology, in the background with progress; the owner asks the real brain a few
  questions (streamed) and goes live. Later Notion edits are read live by the agents; data
  changes are picked up by the incremental sync. No settings page in the MVP.
- **Consultancy demo data:** a second EU Supabase with its seed, and an existing
  "Support Tickets" database in Notion to be mapped.

**Scope limits (MVP):** one Supabase schema (`public`), at most ~25 tables and
15 ontology types, one Notion workspace, only the four contract databases plus
Reports, and every ontology change made through the designer's tools.

**Built part by part,** backend and frontend together, in flow order, so
onboarding works up to the last finished part (see `progress.md`).

**Done when:** NordHaus (new back office) and the consultancy (existing back
office mapped) are both onboarded through the UI without code changes, and both
brains answer questions about their own data.

### Phase 3: Front-line and back-office agents

**3a, the working path** (decided 2026-12-04):

- **Front-line agent** = one small LangGraph graph: `route → respond → check → save`.
  The router (structured call) gives case type (Inform, Status, Request, Hand-over in 3a),
  whether a decision is needed, request type and reference; it picks the playbook and the
  allowed tools. The reply streams.
- **Custom tools only** (no MCP for the front-line): read the persona's own records from
  Supabase (our parameterised SQL from the map, normal fields only, customer ID from the
  session), recall scoped to the customer, read their own requests, `start_request`.
- **Decisions:** rules stay plain sentences in Notion Decision Rules, read live. Inside
  `start_request` a **rule agent** reads the facts the tools actually read, the active rules
  and Staff & Roles, and returns a structured decision (outcome, rule, approver, priority,
  facts used, reason). **`verify()`** (code) checks it: rule exists and is active, every cited
  fact matches what the tools read, approver is a real role that handles the type; anything
  failing falls back to a plain human request. **The floor:** an action always ends with a
  person (human request or hand-over); the customer asking for a person is always a hand-over.
  Requests carry **Priority** (Urgent/Normal).
- **Promise check** (code): a reply promising an outcome without a decision in that turn is
  rewritten once, else handed over.
- **Connected through shared places,** not agent-to-agent calls: Notion Requests, Neon
  `conversations`/`messages`/`agent_events`, the brain. Back-office agents: Case Brief (on each
  request), request watcher (worker, every minute: Done → Decisions row, brain memory, outcome
  message in the chat), Insights Analyst (weekly + a button).
- Chat history lives in our Neon tables (no LangGraph checkpointer). Brain write-back is
  batched in the worker.
- Screens: customer chat with persona picker and decision inspector; Business home shows the
  active rules (read live) and offers to add the Priority field.

Parts: 1 chat tables · 2 rules, rule agent, `verify()`, Priority · 3 front-line agent ·
4 chat screen · 5 requests and Case Brief · 6 request loop · 7 Insights Analyst · 8 check.

**3b, completion:** all 7 case types, image and document check, long
conversations, EN/DE, the learning loop (feedback, signals, nightly `improve`,
conflicts to Notion, incremental sync), Ontology Steward, Quality Auditor,
Knowledge Curator.

3b parts (2026-12-05): 1 all 7 case types (Schedule → Appointment request, Problem → complaint),
EN/DE fixed texts, rolling summary for long chats · 2 image and document check · 3 feedback and
signals · 4 nightly learning (incremental sync, conversation memory, `improve`, conflicts to
Notion) · 5 Ontology Steward · 6 Quality Auditor and Knowledge Curator · 7 NordHaus onboarding and
the scenario check in both businesses.

**Done when:** scenarios 1–8 work from the chat in both businesses, and a Steward
proposal can be produced.

### Phase 4: Data privacy, guardrails and core services

Data minimisation, PII placeholders, special data handling, disconnect/delete
with receipt, input checks with rate limit and AI budget, injection screen,
locked platform block, output checks, onboarding guardrails, Brevo outcome
email, owner resolver with backup, failure handling.

**Done when:** injection, other customer's data, refund pressure, ID upload and
internal notes are all handled safely; traces show placeholders; the outcome
email arrives; deletion leaves a receipt and nothing behind.

### Phase 5: Product and demo readiness

All screens (landing, onboarding polish, business home, ontology view with
proposals, activity, customer chat, privacy, receipt, account page), one API
surface, the worker schedule in one place, per-client settings, the 8 scenarios
written down, planted stories, a "reset demo" command, a 10-minute demo script.

**Done when:** an owner can sign up, onboard, chat as a customer, see the
request and email, log out and back in, and approve a Steward proposal, using
only the UI; "reset demo" restores NordHaus.

### Phase 6: Final testing (local, small data)

`npm run smoke`, the 8 scenarios once each (checking outcomes, not wording), 5
safety prompts, a privacy look, both onboardings, the demo run-through. Small
brains are reused; each AI scenario runs once.

**Done when:** smoke passes, the scenarios and safety prompts behave correctly,
and the demo runs without manual fixes.

### Phase 7: Render deployment

Web Service + Background Worker in Frankfurt from `render.yaml`, one shared env
group, migrations on deploy, a health route with no AI calls, Notion OAuth
redirect, Neon Auth trusted domain, Brevo sender, auto-deploy from `main`.
Production and development share accounts, separated by a Neon branch, Cognee
dataset prefixes and Langfuse tags. After deploy: a short manual check only, and
NordHaus onboarded once in production.

**Done when:** the app is live on HTTPS in Frankfurt with the worker running;
login, password reset, Notion OAuth and the outcome email work; NordHaus answers
a chat message.

## Out of scope for the MVP

- Staff accounts and permissions in our app (staff use Notion), billing,
  analytics dashboards, other channels (WhatsApp, voice), a mobile app.
- Calendars and bookings; Notion automations; several Notion workspaces.
- Writing to the client's Supabase; Supabase OAuth.
- The agent executing payments, refunds or record changes.
- Languages other than English and German.
- Staging environment, CI pipelines, autoscaling, load testing.
