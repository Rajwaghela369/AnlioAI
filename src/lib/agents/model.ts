import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { CallbackHandler } from '@langfuse/langchain';
import { getEnv } from '@/lib/config/env';

/** Gemini on the platform key, for onboarding and back-office agents (not customer chat). */
export function platformModel(options: { temperature?: number } = {}) {
  const env = getEnv();
  return new ChatGoogleGenerativeAI({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    // Current flash models are only served on v1beta.
    apiVersion: 'v1beta',
    temperature: options.temperature ?? 0.2,
    maxRetries: 2,
  });
}

/** Per-call options: a Langfuse trace tagged with the workspace, so deletion can find it. */
export function traced(runName: string, workspaceId: string) {
  return {
    runName,
    callbacks: [new CallbackHandler({ sessionId: workspaceId, tags: [runName] })],
  };
}
