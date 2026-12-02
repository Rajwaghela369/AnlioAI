import { ChatOpenAI } from '@langchain/openai';
import { CallbackHandler } from '@langfuse/langchain';
import { getEnv } from '@/lib/config/env';

export type ReasoningEffort = 'low' | 'medium' | 'high';

/** OpenAI on the platform key, for onboarding and back-office agents (not customer chat). */
export function platformModel(options: { effort?: ReasoningEffort } = {}) {
  const env = getEnv();
  return new ChatOpenAI({
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    reasoning: { effort: options.effort ?? 'low' },
    // Tools together with a reasoning effort need the Responses API on current models.
    useResponsesApi: true,
    // Callers retry themselves, so each attempt is visible in the logs.
    maxRetries: 0,
  });
}

/** The account has no credits or quota left; retrying will not help. */
export function isQuotaError(error: unknown): boolean {
  const err = error as { name?: string; code?: string; message?: string };
  return (
    err.name === 'RateLimitQuotaExhaustedError' ||
    err.code === 'insufficient_quota' ||
    /no credits remaining|insufficient_quota/i.test(err.message ?? '')
  );
}

/** Overloaded or rate limited (429 / 5xx): worth trying again shortly. */
export function isBusyError(error: unknown): boolean {
  if (isQuotaError(error)) return false;
  const status = (error as { status?: number }).status;
  return status === 429 || (status !== undefined && status >= 500);
}

/** Per-call options: a Langfuse trace tagged with the workspace, so deletion can find it. */
export function traced(runName: string, workspaceId: string) {
  return {
    runName,
    callbacks: [new CallbackHandler({ sessionId: workspaceId, tags: [runName] })],
  };
}
