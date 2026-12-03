// Shared by the API routes and the Preview the brain screen (no server imports here).

export const MAX_QUESTION_CHARS = 300;

export type PreviewVariant = 'default' | 'compiled';
export type BrainStatus = 'pending' | 'adding' | 'building' | 'ready' | 'failed';

export type PreviewAnswer = {
  question: string;
  default: string;
  compiled: string;
  at: string;
};

export type PreviewDraft = {
  status: 'building' | 'ready' | 'failed';
  startedAt: string;
  finishedAt?: string;
  /** Sample records sent to each test brain. */
  records: number;
  brains: Record<PreviewVariant, BrainStatus>;
  /** Plain message when status is failed. */
  error?: string;
  /** Questions built from the sample, so they have answers. */
  examples: string[];
  /** Newest last, at most 10. */
  answers: PreviewAnswer[];
  /** The owner's verdict; required before Continue. */
  choice?: PreviewVariant;
};

/** POST /api/onboarding/preview/build → PreviewDraft (status building; 409 while a build runs). */
/** GET  /api/onboarding/preview/status → { draft: PreviewDraft | null } (poll every 5 s while building). */
/** POST /api/onboarding/preview/ask { question } → PreviewDraft (with the new answer). 409 unless ready. */
/** POST /api/onboarding/preview/choose { choice } → PreviewDraft. */
/** POST /api/onboarding/preview/continue → { next } (409 without a choice); deletes the test brains. */

export type PreviewBrainView = { draft: PreviewDraft | null };
