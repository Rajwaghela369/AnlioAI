import { LangfuseClient } from '@langfuse/client';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { startActiveObservation } from '@langfuse/tracing';
import { getEnv } from '@/lib/config/env';

/**
 * Langfuse, on the v6 JS SDK.
 *
 * The v3 SDK's ingestion endpoint (POST /api/public/ingestion) was switched off
 * on Langfuse Cloud on 19 Nov 2026 and now returns 410 for traces, so tracing
 * goes through OpenTelemetry: a LangfuseSpanProcessor exports spans, and
 * `@langfuse/tracing` creates the observations.
 *
 * Every trace is tagged with the session ID, so a session's traces can be found
 * and removed by the deletion job's Langfuse step, and one visitor's traces are
 * never mixed with another's.
 */

let processor: LangfuseSpanProcessor | undefined;
let client: LangfuseClient | undefined;

/**
 * The span processor, registered once per process — from `instrumentation.ts`
 * in the Next.js app, and at the worker's entry point.
 */
export function getSpanProcessor(): LangfuseSpanProcessor {
  const env = getEnv();

  processor ??= new LangfuseSpanProcessor({
    publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY,
    baseUrl: env.LANGFUSE_BASE_URL,
  });

  return processor;
}

/** Client for the public API: prompts, datasets and scores. */
export function getLangfuseClient(): LangfuseClient {
  const env = getEnv();

  client ??= new LangfuseClient({
    publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY,
    baseUrl: env.LANGFUSE_BASE_URL,
  });

  return client;
}

/**
 * Verifies the credentials against the public API.
 *
 * This is a read, so it either authenticates or it does not — unlike a trace
 * write, which the SDK swallows by design ("SDK errors cannot break your
 * application"). The health check needs an answer it can fail on.
 */
export async function checkLangfuseAuth(): Promise<{ projectName: string }> {
  const env = getEnv();
  const auth = Buffer.from(`${env.LANGFUSE_PUBLIC_KEY}:${env.LANGFUSE_SECRET_KEY}`).toString(
    'base64',
  );

  const res = await fetch(new URL('/api/public/projects', env.LANGFUSE_BASE_URL), {
    headers: { authorization: `Basic ${auth}`, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Langfuse ${res.status} on /api/public/projects`);
  }

  const body = (await res.json()) as { data?: Array<{ name?: string }> };
  return { projectName: body.data?.[0]?.name ?? '(unnamed project)' };
}

/**
 * Writes one real trace through the OTel pipeline and flushes it, so the check
 * covers the ingestion path and not just the credentials.
 */
export async function emitTestTrace(): Promise<{ traceId: string }> {
  let traceId = '';

  await startActiveObservation('infra.health_check', async (span) => {
    span.update({ input: 'health check', output: 'ok' });
    traceId = span.traceId;
  });

  await getSpanProcessor().forceFlush();
  return { traceId };
}

/** Basic-auth header for the public API, which is not exposed by the SDK. */
function publicApiHeaders(): HeadersInit {
  const env = getEnv();
  const auth = Buffer.from(`${env.LANGFUSE_PUBLIC_KEY}:${env.LANGFUSE_SECRET_KEY}`).toString(
    'base64',
  );
  return { authorization: `Basic ${auth}`, accept: 'application/json' };
}

/** Trace IDs belonging to a session, found through its observations. */
export async function findSessionTraceIds(sessionId: string): Promise<string[]> {
  const env = getEnv();
  const url = new URL('/api/public/v2/observations', env.LANGFUSE_BASE_URL);
  url.searchParams.set('sessionId', sessionId);
  url.searchParams.set('limit', '100');

  const ids = new Set<string>();
  let cursor: string | undefined;

  do {
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await fetch(url, {
      headers: publicApiHeaders(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Langfuse ${res.status} listing observations`);

    const body = (await res.json()) as {
      data?: Array<{ traceId?: string }>;
      meta?: { nextCursor?: string | null };
    };

    for (const o of body.data ?? []) if (o.traceId) ids.add(o.traceId);
    cursor = body.meta?.nextCursor ?? undefined;
  } while (cursor);

  return [...ids];
}

/**
 * Deletes every trace belonging to a session, for the deletion job's Langfuse
 * step.
 *
 * Absence is decided by the observations listing, so "nothing to delete" is a
 * read result rather than an inferred 404. Returns the count so the step can
 * record `done` or `skipped` honestly.
 *
 * Unlike the Cognee step, this cannot confirm the deletion by reading back:
 * Langfuse processes the delete asynchronously, and the public API is
 * documented as lagging by minutes — measured here, a deleted trace was still
 * listed immediately afterwards and gone about ten seconds later. So the
 * acknowledged DELETE is what the step trusts; a read-back would fail
 * legitimate deletions.
 */
export async function deleteSessionTraces(sessionId: string): Promise<number> {
  const traceIds = await findSessionTraceIds(sessionId);
  if (traceIds.length === 0) return 0;

  const res = await fetch(new URL('/api/public/traces', getEnv().LANGFUSE_BASE_URL), {
    method: 'DELETE',
    headers: { ...publicApiHeaders(), 'content-type': 'application/json' },
    body: JSON.stringify({ traceIds }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) throw new Error(`Langfuse ${res.status} deleting ${traceIds.length} traces`);

  return traceIds.length;
}

export async function shutdownLangfuse(): Promise<void> {
  if (processor) await processor.shutdown();
}
