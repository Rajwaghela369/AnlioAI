import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { CallbackHandler } from '@langfuse/langchain';
import { getEnv } from '@/lib/config/env';

/** Gemini on the platform key, for onboarding and back-office agents (not customer chat). */
export function platformModel(
  options: { temperature?: number; thinking?: 'LOW' | 'MEDIUM' | 'HIGH' } = {},
) {
  const env = getEnv();
  return new ChatGoogleGenerativeAI({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    // Current flash models are only served on v1beta.
    apiVersion: 'v1beta',
    temperature: options.temperature ?? 0.2,
    // Callers retry themselves, so each attempt is visible in the logs.
    maxRetries: 0,
    ...(options.thinking ? { thinkingConfig: { thinkingLevel: options.thinking } } : {}),
    ...(options.thinking ? { thinkingConfig: { thinkingLevel: options.thinking } } : {}),
  });
}

/** Gemini is overloaded or rate limited (503 / 429): worth trying again shortly. */
export function isBusyError(error: unknown): boolean {
  const status = (error as { status?: number }).status;
  return status === 503 || status === 429 || /\[(503|429)\b/.test((error as Error).message ?? '');
}

/** Per-call options: a Langfuse trace tagged with the workspace, so deletion can find it. */
export function traced(runName: string, workspaceId: string) {
  return {
    runName,
    callbacks: [new CallbackHandler({ sessionId: workspaceId, tags: [runName] })],
  };
}
