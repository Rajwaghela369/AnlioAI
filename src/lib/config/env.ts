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

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ENFORCE_EU_REGIONS: booleanish,

  DATABASE_URL: z.string().url(),

  // 32 bytes, base64 — AES-256-GCM master key for session credentials.
  SESSION_MASTER_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, {
      message: 'SESSION_MASTER_KEY must be 32 bytes encoded as base64',
    }),

  // Cognee Cloud: per-tenant host, no /api suffix.
  // Internal integration on our own workspace, for local development of the
  // back office. Client businesses connect their own workspace through OAuth
  // (Phase 2), decrypted per call.
  NOTION_TOKEN: z.string().min(1).optional(),

  // Admin connection to our own demo Supabase; used only by the seed script.
  DEMO_SUPABASE_ADMIN_URL: z.preprocess((v) => v || undefined, z.string().url().optional()),

  COGNEE_BASE_URL: z.string().url(),
  COGNEE_API_KEY: z.string().min(1),
  COGNEE_TENANT_ID: z.string().min(1),
  // The tenant host does not name a region, so the workspace region is
  // declared here and held to the EU rule below.
  COGNEE_REGION: z.string().min(2).default('eu'),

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

  const supabaseHost = e.DEMO_SUPABASE_ADMIN_URL ? safeHost(e.DEMO_SUPABASE_ADMIN_URL) : undefined;
  if (supabaseHost && !/(^|[.-])eu-/.test(supabaseHost)) {
    findings.push({ service: 'Supabase', detail: `host "${supabaseHost}" is not in an EU region` });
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
