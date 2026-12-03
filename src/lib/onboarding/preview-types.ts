// Shared by the API routes and the Preview the brain screen (no server imports here).

export const MAX_QUESTION_CHARS = 300;

export type PreviewStatus = 'building' | 'ready' | 'failed';
export type BrainStage = 'pending' | 'adding' | 'building' | 'ready' | 'failed';

export type PreviewAnswer = { question: string; answer: string; at: string };

export type PreviewDraft = {
  status: PreviewStatus;
  /** Finer progress of the one test brain, built with the owner's map. */
  stage: BrainStage;
  startedAt: string;
  finishedAt?: string;
  /** Sample records sent to the test brain. */
  records: number;
  /** Plain message when status is failed. */
  error?: string;
  /** Questions built from the sample, so they have answers. */
  examples: string[];
  /** Newest last, at most 10. */
  answers: PreviewAnswer[];
};

/** POST /api/onboarding/preview/build → PreviewDraft (status building; 409 while a build runs). */
/** GET  /api/onboarding/preview/status → { draft: PreviewDraft | null } (poll every 5 s while building). */
/** POST /api/onboarding/preview/ask { question } → PreviewDraft (with the new answer). 409 unless ready. */
/** POST /api/onboarding/preview/continue → { next } (409 unless ready); deletes the test brain. */

export type PreviewBrainView = { draft: PreviewDraft | null };
