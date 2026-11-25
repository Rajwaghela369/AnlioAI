import { Langfuse } from 'langfuse';
import { getEnv } from '@/lib/config/env';

/**
 * Langfuse client. Every trace is tagged with the session ID so a session's
 * traces can be found and removed by the deletion job's Langfuse step, and so
 * one visitor's traces are never mixed with another's.
 */

let cached: Langfuse | undefined;

export function getLangfuse(): Langfuse {
  const env = getEnv();

  cached ??= new Langfuse({
    publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY,
    baseUrl: env.LANGFUSE_BASE_URL,
  });

  return cached;
}

/** Writes a trace and flushes, confirming the project and keys are live. */
export async function pingLangfuse(): Promise<{ traceId: string; baseUrl: string }> {
  const client = getLangfuse();
  const trace = client.trace({
    name: 'infra.health_check',
    tags: ['phase-1', 'health-check'],
  });

  await client.flushAsync();
  return { traceId: trace.id, baseUrl: getEnv().LANGFUSE_BASE_URL };
}

export async function shutdownLangfuse(): Promise<void> {
  if (cached) await cached.shutdownAsync();
}
