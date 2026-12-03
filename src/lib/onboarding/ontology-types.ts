import type { CompiledOntology } from '@/lib/ontology/compile-cognee';
import type { Ontology } from '@/lib/ontology/schema';

// Shared by the API routes and the Design the ontology screen (no server imports here).

export const MAX_TYPES = 15;
export const MAX_CHAT_CHARS = 1000;

export type ChatTurn = { role: 'owner' | 'designer'; text: string; at: string };

export type OntologyDraft = {
  ontology: Ontology;
  /** Plain-language problems; Continue is blocked while there are any. */
  issues: string[];
  createdAt: string;
  /** Earlier versions, newest last (max 20); Undo restores the last one. */
  history: Ontology[];
  /** The designer conversation, oldest first (max 40 turns). */
  chat: ChatTurn[];
  /** Cognee's format, made on Continue from the approved map. */
  compiled?: CompiledOntology;
  /** Whether the brain uses `compiled` or Cognee's default; null until the preview decides. */
  useCompiledInBrain?: boolean | null;
};

/** POST /api/onboarding/ontology/draft → OntologyDraft (also saved). */
/** POST /api/onboarding/ontology/chat { message } → { draft, reply, changed }. */
/** POST /api/onboarding/ontology/undo → OntologyDraft (409 when there is nothing to undo). */
/** POST /api/onboarding/ontology/continue → { next } (409 { error } while issues remain). */

export type DesignOntologyView = { draft: OntologyDraft | null };
