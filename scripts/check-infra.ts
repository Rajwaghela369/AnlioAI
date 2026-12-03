/**
 * Phase 1, step 1 gate: every piece of infrastructure answers, and all of it
 * sits in the EU.
 *
 *   npm run check:infra
 *
 * Each check runs independently so one missing credential does not hide the
 * state of the rest. Exit code 1 if any check fails.
 */

import 'dotenv/config';

import { NodeSDK } from '@opentelemetry/sdk-node';

import { assertEuRegions, checkEuRegions, getEnv } from '../src/lib/config/env';
import { pingDb } from '../src/lib/db/client';
import { pingCognee } from '../src/lib/cognee/client';
import { platformBrain } from '../src/lib/cognee/connection';
import { withReadOnlyClient } from '../src/lib/supabase/client';
import { pingEmbeddings, pingGemini } from '../src/lib/llm/gemini';
import {
  checkLangfuseAuth,
  emitTestTrace,
  getSpanProcessor,
  shutdownLangfuse,
} from '../src/lib/observability/langfuse';

type Result = { name: string; ok: boolean; detail: string };

async function check(name: string, fn: () => Promise<string>): Promise<Result> {
  const started = Date.now();
  try {
    const detail = await fn();
    return { name, ok: true, detail: `${detail} (${Date.now() - started}ms)` };
  } catch (error) {
    return { name, ok: false, detail: (error as Error).message };
  }
}

async function main() {
  let env;
  try {
    env = getEnv();
  } catch (error) {
    console.error(`✗ environment\n${(error as Error).message}`);
    process.exit(1);
  }

  const regionFindings = checkEuRegions(env);
  const results: Result[] = [
    {
      name: 'EU regions',
      ok: regionFindings.length === 0,
      detail:
        regionFindings.length === 0
          ? 'Neon, Supabase, Langfuse and Cognee all resolve to EU hosts'
          : regionFindings.map((f) => `${f.service}: ${f.detail}`).join('; '),
    },
  ];

  if (env.ENFORCE_EU_REGIONS) {
    // Surface the region problem before spending calls on the services.
    try {
      assertEuRegions(env);
    } catch {
      /* already reported above; continue so the operator sees the full picture */
    }
  }

  // Tracing is OpenTelemetry-based from SDK v6, so the exporter has to be
  // registered before any observation is created.
  const otel = new NodeSDK({ spanProcessors: [getSpanProcessor()] });
  otel.start();

  results.push(
    await check('Neon', async () => {
      const { version } = await pingDb();
      return `Postgres ${version}`;
    }),
    await check('Supabase (demo)', async () => {
      if (!env.DEMO_SUPABASE_ADMIN_URL) return 'skipped: DEMO_SUPABASE_ADMIN_URL not set';
      const { rows } = await withReadOnlyClient(env.DEMO_SUPABASE_ADMIN_URL, (c) =>
        c.query<{ version: string }>('select version()'),
      );
      return `${rows[0].version.split(' ').slice(0, 2).join(' ')} at ${new URL(env.DEMO_SUPABASE_ADMIN_URL).host}`;
    }),
    await check('Cognee', async () => {
      const brain = platformBrain();
      if (!brain)
        return 'skipped: COGNEE_BASE_URL / COGNEE_API_KEY not set (each business connects its own)';
      await pingCognee(brain);
      return `reachable at ${new URL(brain.baseUrl).host} (${env.COGNEE_REGION})`;
    }),
    await check('Gemini', async () => {
      const { model, reply } = await pingGemini();
      return `${model} replied "${reply}"`;
    }),
    await check('Gemini embeddings', async () => {
      const { model, dimensions } = await pingEmbeddings();
      return `${model}, ${dimensions} dimensions`;
    }),
    await check('Langfuse auth', async () => {
      const { projectName } = await checkLangfuseAuth();
      return `project "${projectName}" on ${new URL(env.LANGFUSE_BASE_URL).host}`;
    }),
    await check('Langfuse tracing', async () => {
      const { traceId } = await emitTestTrace();
      return `trace ${traceId} exported`;
    }),
  );

  for (const r of results) {
    console.log(`${r.ok ? '✓' : '✗'} ${r.name.padEnd(18)} ${r.detail}`);
  }

  await shutdownLangfuse();
  await otel.shutdown();

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    console.error(`\n${failed.length} of ${results.length} checks failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length} checks passed.`);
}

void main();
