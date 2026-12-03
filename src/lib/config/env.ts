import { z } from 'zod';

/**
 * Single place where process.env is read. Every other module imports `env`,
 * so a missing or malformed variable fails at startup instead of mid-request.
 */

/** Reads an optional boolean env var; absent means the safe default, `true`. */
const booleanish = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => (v === undefined ? true : v === 'true' || v === '1'));

/** Optional variable; an empty value in .env counts as not set. */
const optional = <T extends z.ZodType>(type: T) =>
  z.preprocess((v) => v || undefined, type.optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ENFORCE_EU_REGIONS: booleanish,

  DATABASE_URL: z.string().url(),

  // Public base URL of the app, for OAuth redirects and links.
  APP_URL: z.string().url().default('http://localhost:3000'),

  // Neon Auth (managed Better Auth): Console → Auth → Project Info.
  NEON_AUTH_BASE_URL: optional(z.string().url()),
  NEON_AUTH_COOKIE_SECRET: optional(z.string().min(32)),

  // 32 bytes, base64 — AES-256-GCM master key for stored credentials.
  SESSION_MASTER_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, {
    message: 'SESSION_MASTER_KEY must be 32 bytes encoded as base64',
  }),

  // Notion internal integration, for local development and demo setup.
  NOTION_TOKEN: optional(z.string().min(1)),
  // A page shared with that integration; demo databases and test pages go under it.
  NOTION_DEMO_PARENT_PAGE_ID: optional(z.string().min(1)),
  // Notion public integration, for clients connecting their own workspace.
  NOTION_OAUTH_CLIENT_ID: optional(z.string().min(1)),
  NOTION_OAUTH_CLIENT_SECRET: optional(z.string().min(1)),

  // Admin connections to our own demo Supabase projects; seed and setup scripts only.
  DEMO_SUPABASE_ADMIN_URL: optional(z.string().url()),
  DEMO_CONSULTANCY_SUPABASE_ADMIN_URL: optional(z.string().url()),

  // Our own Cognee Cloud test tenant, for check:infra only. Each business
  // connects its own tenant during onboarding (stored encrypted per workspace).
  COGNEE_BASE_URL: optional(z.string().url()),
  COGNEE_API_KEY: optional(z.string().min(1)),
  // The tenant host does not name a region, so the workspace region is
  // declared here and held to the EU rule below.
  COGNEE_REGION: z.string().min(2).default('eu'),

  // Agents (LangChain) run on OpenAI; Gemini stays for the infra check and embeddings.
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_MODEL: z.string().min(1).default('gpt-5.4-mini'),

  GEMINI_API_KEY: z.string().min(1),
  GEMINI_MODEL: z.string().min(1).default('gemini-3-flash-preview'),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),

  LANGFUSE_BASE_URL: z.string().url().default('https://cloud.langfuse.com'),
  LANGFUSE_PUBLIC_KEY: z.string().min(1),
  LANGFUSE_SECRET_KEY: z.string().min(1),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment:\n${issues}\n\nSee .env.example.`);
  }

  return parsed.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= load();
  return cached;
}

/**
 * Phase 1 requires Neon, Langfuse and Cognee to run in the EU. Region choice is
 * a one-way door — moving later means recreating the projects — so it is
 * asserted at startup rather than left to a checklist.
 */
export type RegionFinding = { service: string; detail: string };

const EU_NEON_HINTS = ['eu-central-1', 'eu-west-2', 'eu-west-3', 'europe-west'];

export function checkEuRegions(e: Env = getEnv()): RegionFinding[] {
  const findings: RegionFinding[] = [];

  const dbHost = safeHost(e.DATABASE_URL);
  if (dbHost && !EU_NEON_HINTS.some((hint) => dbHost.includes(hint))) {
    findings.push({
      service: 'Neon',
      detail: `host "${dbHost}" does not name an EU region (expected one of ${EU_NEON_HINTS.join(', ')})`,
    });
  }

  const lfHost = safeHost(e.LANGFUSE_BASE_URL);
  if (lfHost === 'us.cloud.langfuse.com') {
    findings.push({
      service: 'Langfuse',
      detail: 'us.cloud.langfuse.com is the US region; use https://cloud.langfuse.com',
    });
  }

  for (const url of [e.DEMO_SUPABASE_ADMIN_URL, e.DEMO_CONSULTANCY_SUPABASE_ADMIN_URL]) {
    const host = url ? safeHost(url) : undefined;
    if (host && !/(^|[.-])eu-/.test(host)) {
      findings.push({ service: 'Supabase', detail: `host "${host}" is not in an EU region` });
    }
  }

  const authHost = e.NEON_AUTH_BASE_URL ? safeHost(e.NEON_AUTH_BASE_URL) : undefined;
  if (authHost && !EU_NEON_HINTS.some((hint) => authHost.includes(hint))) {
    findings.push({
      service: 'Neon Auth',
      detail: `host "${authHost}" does not name an EU region`,
    });
  }

  // Cognee Cloud hosts are tenant-<id>.aws|gcp.cognee.ai — the region is not in
  // the URL, so the declared COGNEE_REGION is what gets checked.
  if (!/^eu/i.test(e.COGNEE_REGION)) {
    findings.push({
      service: 'Cognee',
      detail: `COGNEE_REGION="${e.COGNEE_REGION}" is not an EU region; the workspace region cannot be changed after creation`,
    });
  }

  return findings;
}

export function assertEuRegions(e: Env = getEnv()): void {
  if (!e.ENFORCE_EU_REGIONS) return;

  const findings = checkEuRegions(e);
  if (findings.length === 0) return;

  const lines = findings.map((f) => `  - ${f.service}: ${f.detail}`).join('\n');
  throw new Error(
    `Non-EU infrastructure detected:\n${lines}\n\n` +
      'Fix the region or set ENFORCE_EU_REGIONS=false for local test infrastructure.',
  );
}

function safeHost(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}
