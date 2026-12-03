import { z } from 'zod';

// Shared by the API routes and the Connect your brain screen (no server imports here).

export const connectBrainSchema = z.object({
  baseUrl: z.string().trim().min(1, 'Paste your Cognee Cloud URL.').max(300),
  apiKey: z.string().trim().min(8, 'Paste your Cognee API key.').max(500),
});

export type BrainDraft = {
  /** e.g. tenant-1234.aws.cognee.ai; the key is never sent back. */
  host: string;
  connectedAt: string;
  /** Datasets already in their Cognee; we only touch the ones we create. */
  datasets: number;
};

/** POST /api/onboarding/brain { baseUrl, apiKey } → BrainDraft, or { error } (400 bad URL/key, 502 unreachable). */
/** POST /api/onboarding/brain/continue → { next } (409 when not connected). */

export type ConnectBrainView = { draft: BrainDraft | null };
