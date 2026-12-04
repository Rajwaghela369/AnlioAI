import type { Ontology } from '@/lib/ontology/schema';
import type { BusinessPack } from './brief-types';

// Shared by the API route and the Review and approve screen (no server imports here).

export type ReviewView = {
  connections: {
    supabase: string | null;
    cognee: string | null;
    notion: { workspaceName: string; pageTitle: string; pageUrl: string } | null;
  };
  ontology: Ontology | null;
  backOffice: {
    parts: { title: string; url: string; created: boolean }[];
    reportsUrl: string;
    staff: number;
    rules: number;
  } | null;
  brief: { summary: string; rules: string[]; pack: BusinessPack } | null;
  /** Rows per type that go into the brain; null when the count could not be read. */
  size: { types: { name: string; rows: number }[]; total: number } | null;
  /** What is still missing, as plain sentences with the step to fix it; approve is blocked while any remain. */
  missing: { message: string; step: string }[];
};

// POST /api/onboarding/review/approve → { next: '/onboarding/build' } and the build starts in the background.
// Errors: { error } with 409 when something is missing or a build is already running.
