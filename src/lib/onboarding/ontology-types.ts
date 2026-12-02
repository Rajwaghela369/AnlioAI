import type { Ontology } from '@/lib/ontology/schema';

// Shared by the API routes and the Design the ontology screen (no server imports here).

export const MAX_TYPES = 15;

export type OntologyDraft = {
  ontology: Ontology;
  /** Plain-language problems; Continue is blocked while there are any. */
  issues: string[];
  createdAt: string;
};

/** POST /api/onboarding/ontology/draft → OntologyDraft (also saved). */
/** POST /api/onboarding/ontology/continue → { next } (409 { error } while issues remain). */

export type DesignOntologyView = { draft: OntologyDraft | null };
