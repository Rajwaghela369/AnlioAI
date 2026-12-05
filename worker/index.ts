/**
 * The Node worker.
 *
 * Long-running work lives here rather than in Next.js route handlers, because
 * serverless functions have execution limits and these jobs do not fit them:
 * the hourly sweeper, the deletion job, and later the onboarding runs,
 * simulations and polling.
 *
 *   npm run worker          # long-running
 *   npm run sweep           # one sweep, then exit
 */

import 'dotenv/config';

import cron from 'node-cron';
import { NodeSDK } from '@opentelemetry/sdk-node';

import { assertEuRegions, getEnv } from '../src/lib/config/env';
import { disconnectDb } from '../src/lib/db/client';
import { logger } from '../src/lib/logging/logger';
import { getSpanProcessor, shutdownLangfuse } from '../src/lib/observability/langfuse';
import { runRequestLoop } from '../src/lib/backoffice/request-loop';
import { writeWeeklyInsights } from '../src/lib/insights/analyst';
import { sweep } from '../src/lib/workspace/sweeper';

/** Hourly, on the hour. */
const SWEEP_SCHEDULE = process.env.SWEEP_SCHEDULE ?? '0 * * * *';
/** Every minute: requests staff finished, and briefs to retry. */
const REQUESTS_SCHEDULE = '* * * * *';
/** Mondays at 07:00: the weekly Insights report. */
const INSIGHTS_SCHEDULE = '0 7 * * 1';
/** A run that hangs (e.g. a network call cut off while the machine slept) must not block later runs. */
const REQUESTS_LIMIT_MS = 5 * 60_000;

async function main() {
  const env = getEnv();
  assertEuRegions(env);

  // Tracing is OpenTelemetry-based, so the exporter is registered before any
  // work starts.
  const otel = new NodeSDK({ spanProcessors: [getSpanProcessor()] });
  otel.start();

  const once = process.argv.includes('--once');

  if (once) {
    const result = await sweep();
    logger.info('worker.sweep_once', result);
    await shutdown(otel);
    return;
  }

  let running = false;

  const task = cron.schedule(SWEEP_SCHEDULE, async () => {
    // A sweep that overruns its hour must not start a second copy of itself;
    // `skip locked` would keep them off the same rows, but there is no reason
    // to pile up runs.
    if (running) {
      logger.warn('worker.sweep_overlap_skipped');
      return;
    }

    running = true;
    try {
      await sweep();
    } catch (error) {
      logger.error('worker.sweep_failed', { error: error as Error });
    } finally {
      running = false;
    }
  });

  let looping = false;
  const requests = cron.schedule(REQUESTS_SCHEDULE, async () => {
    if (looping) return;
    looping = true;
    try {
      await withTimeLimit(runRequestLoop(), REQUESTS_LIMIT_MS);
    } catch (error) {
      logger.error('worker.requests_failed', { error: error as Error });
    } finally {
      looping = false;
    }
  });

  const insights = cron.schedule(INSIGHTS_SCHEDULE, async () => {
    try {
      await writeWeeklyInsights();
    } catch (error) {
      logger.error('worker.insights_failed', { error: error as Error });
    }
  });

  logger.info('worker.started', { schedule: SWEEP_SCHEDULE, node_env: env.NODE_ENV });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      logger.info('worker.stopping', { signal });
      void task.stop();
      void requests.stop();
      void insights.stop();
      void shutdown(otel).then(() => process.exit(0));
    });
  }
}

function withTimeLimit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Run took longer than ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

async function shutdown(otel: NodeSDK): Promise<void> {
  await shutdownLangfuse();
  await otel.shutdown();
  await disconnectDb();
}

main().catch((error) => {
  logger.error('worker.start_failed', { error: error as Error });
  process.exit(1);
});
