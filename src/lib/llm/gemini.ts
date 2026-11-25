import { GoogleGenAI } from '@google/genai';
import { getEnv } from '@/lib/config/env';

/**
 * Gemini access.
 *
 * Phase 1 uses the platform key from the environment for seeding, the sync job
 * and health checks. From Phase 3 each session supplies its own key, decrypted
 * from the session store — hence `clientForKey`, which is what the per-session
 * path will call.
 */

let cached: GoogleGenAI | undefined;

export function clientForKey(apiKey: string): GoogleGenAI {
  // The SDK defaults to API version v1, where several current models — including
  // the 3.x flash family — are not exposed and answer 404. v1beta serves them.
  return new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
}

/** Platform client. Not for customer conversations. */
export function getPlatformClient(): GoogleGenAI {
  cached ??= clientForKey(getEnv().GEMINI_API_KEY);
  return cached;
}

/** Verifies the key and the configured model actually answer. */
export async function pingGemini(apiKey?: string): Promise<{ model: string; reply: string }> {
  const env = getEnv();
  const client = apiKey ? clientForKey(apiKey) : getPlatformClient();

  const res = await client.models.generateContent({
    model: env.GEMINI_MODEL,
    contents: 'Reply with the single word: ready',
  });

  return { model: env.GEMINI_MODEL, reply: (res.text ?? '').trim() };
}

/** Verifies the embedding model, which Cognee also needs configured. */
export async function pingEmbeddings(): Promise<{ model: string; dimensions: number }> {
  const env = getEnv();
  const res = await getPlatformClient().models.embedContent({
    model: env.GEMINI_EMBEDDING_MODEL,
    contents: 'health check',
  });

  const values = res.embeddings?.[0]?.values ?? [];
  return { model: env.GEMINI_EMBEDDING_MODEL, dimensions: values.length };
}
