import { z } from 'zod';

// Shared by the API routes and the Build screen (no server imports here).

export const MAX_QUESTION_CHARS = 300;
export const askSchema = z.object({
  question: z.string().trim().min(1, 'Type a question first.').max(MAX_QUESTION_CHARS),
});

export type BuildStage = 'reading' | 'adding' | 'building' | 'ready' | 'failed';

export type BuildDraft = {
  status: 'building' | 'ready' | 'failed';
  stage: BuildStage;
  startedAt: string;
  finishedAt?: string;
  /** Records read from their database, and how many of them are new to the brain. */
  documents?: number;
  added?: number;
  pending?: number;
  error?: string;
  /** Questions about real records; cleared when the workspace goes live. */
  examples: string[];
};

export type BuildView = { draft: BuildDraft | null };

// GET  /api/onboarding/build/status → BuildDraft | null
// POST /api/onboarding/build/retry  → BuildDraft (409 while building)
// POST /api/onboarding/build/ask { question } → text stream of the answer (plain text, not JSON);
//      errors before the answer starts: { error } with 400/409/502
// POST /api/onboarding/build/go-live → { next: '/home' } (409 unless ready)
