import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { compileForCognee } from '@/lib/ontology/compile-cognee';
import { runDesigner, type DesignerEvents } from '@/lib/ontology/designer-agent';
import { suggestOntology } from '@/lib/ontology/draft-agent';
import { mergeSuggestion } from '@/lib/ontology/merge';
import type { Ontology } from '@/lib/ontology/schema';
import { buildSkeleton } from '@/lib/ontology/skeleton';
import { validateOntology } from '@/lib/ontology/validate';
import { readOnlyUrlFor } from '@/lib/supabase/client';
import { discoverSchema, type DiscoveredSchema } from '@/lib/supabase/discovery';
import { getBriefDraft } from './brief-step';
import type { ChatTurn, DesignOntologyView, OntologyDraft } from './ontology-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';
import { getSupabaseDraft } from './supabase-step';
import type { ColumnFlag, SupabaseDraft } from './supabase-types';

const MAX_HISTORY = 20;
const MAX_TURNS = 40;

export async function getOntologyDraft(workspaceId: string): Promise<OntologyDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.ontology as Partial<OntologyDraft> | undefined;
  if (!draft?.ontology || !Array.isArray(draft.issues)) return null;
  // Drafts from before the designer chat have no history or chat yet.
  return {
    ontology: draft.ontology,
    issues: draft.issues,
    createdAt: draft.createdAt ?? new Date().toISOString(),
    history: draft.history ?? [],
    chat: draft.chat ?? [],
    compiled: draft.compiled,
  };
}

export async function getDesignOntologyView(workspaceId: string): Promise<DesignOntologyView> {
  return { draft: await getOntologyDraft(workspaceId) };
}

/** Database structure (code) + names and roles (AI) → checked draft, saved at once. */
export async function createOntologyDraft(workspaceId: string): Promise<OntologyDraft> {
  await requireStepReached(workspaceId, 'design_ontology');
  const supabase = await requireSupabase(workspaceId);
  const flags = flagsOf(supabase.tables);
  const previous = await getOntologyDraft(workspaceId);

  const schema = await readSchema(workspaceId);
  const skeleton = buildSkeleton(schema, flags);
  const brief = await getBriefDraft(workspaceId);
  const suggestion = await suggestOntology(workspaceId, skeleton, brief);
  const ontology = mergeSuggestion(skeleton, suggestion);
  const issues = validateOntology(ontology, schema, flags);

  // Recreating keeps the old map in the history, so Undo can bring it back.
  const draft: OntologyDraft = {
    ontology,
    issues,
    createdAt: new Date().toISOString(),
    history: previous ? remember(previous.history, previous.ontology) : [],
    chat: previous?.chat ?? [],
  };
  await saveDraft(workspaceId, 'ontology', draft);
  logger.info('ontology.draft_saved', {
    workspace_id: workspaceId,
    types: ontology.types.length,
    relations: ontology.relations.length,
    roles: ontology.types.filter((t) => t.role).length,
    issues: issues.length,
  });
  return draft;
}

/** One owner message: the designer agent edits the map through its tools, then it is checked. */
/**
 * Checks everything up front (so bad requests still get a normal error), then returns the run,
 * which streams the designer's reply through `events` and saves the map only when it finishes.
 */
export async function startOntologyChat(workspaceId: string, message: string) {
  await requireStepReached(workspaceId, 'design_ontology');
  const draft = await getOntologyDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Create the first draft before chatting.');
  const supabase = await requireSupabase(workspaceId);
  return (events: DesignerEvents) => chatOntology(workspaceId, message, draft, supabase, events);
}

async function chatOntology(
  workspaceId: string,
  message: string,
  draft: OntologyDraft,
  supabase: Awaited<ReturnType<typeof requireSupabase>>,
  events: DesignerEvents,
): Promise<{ draft: OntologyDraft; reply: string; changed: boolean }> {
  const flags = flagsOf(supabase.tables);
  const result = await runDesigner(
    workspaceId,
    {
      ontology: draft.ontology,
      chat: draft.chat,
      message,
      tables: supabase.tables,
      flags,
      loadSchema: () => readSchema(workspaceId),
    },
    events,
  );
  const changed = result.changes > 0;
  const now = new Date().toISOString();
  const turns: ChatTurn[] = [
    { role: 'owner', text: message, at: now },
    { role: 'designer', text: result.reply, at: now },
  ];
  const next: OntologyDraft = {
    ...draft,
    ontology: result.ontology,
    issues: changed ? validateOntology(result.ontology, supabase, flags) : draft.issues,
    history: changed ? remember(draft.history, draft.ontology) : draft.history,
    chat: [...draft.chat, ...turns].slice(-MAX_TURNS),
  };
  await saveDraft(workspaceId, 'ontology', next);
  logger.info('ontology.chat_saved', {
    workspace_id: workspaceId,
    changes: result.changes,
    issues: next.issues.length,
    versions: next.history.length,
  });
  return { draft: next, reply: result.reply, changed };
}

/** Restores the version before the last change. */
export async function undoOntology(workspaceId: string): Promise<OntologyDraft> {
  await requireStepReached(workspaceId, 'design_ontology');
  const draft = await getOntologyDraft(workspaceId);
  const previous = draft?.history.at(-1);
  if (!draft || !previous) throw new HttpError(409, 'There is nothing to undo.');
  const supabase = await requireSupabase(workspaceId);

  const next: OntologyDraft = {
    ...draft,
    ontology: previous,
    issues: validateOntology(previous, supabase, flagsOf(supabase.tables)),
    history: draft.history.slice(0, -1),
    chat: [
      ...draft.chat,
      { role: 'designer' as const, text: 'Undid the last change.', at: new Date().toISOString() },
    ].slice(-MAX_TURNS),
  };
  await saveDraft(workspaceId, 'ontology', next);
  logger.info('ontology.undone', { workspace_id: workspaceId, versions: next.history.length });
  return next;
}

export async function confirmOntology(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'design_ontology');
  const draft = await getOntologyDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Create the first draft before continuing.');
  if (draft.issues.length > 0) {
    throw new HttpError(409, 'Fix the listed problems before continuing.');
  }
  const compiled = compileForCognee(draft.ontology);
  await saveDraft(workspaceId, 'ontology', { ...draft, compiled });
  logger.info('ontology.compiled', {
    workspace_id: workspaceId,
    classes: draft.ontology.types.length,
    links: draft.ontology.relations.length,
    turtle_chars: compiled.ontologyTurtle.length,
    prompt_chars: compiled.extractionPrompt.length,
  });
  if (stepIndex(step) < stepIndex('connect_brain')) await goToStep(workspaceId, 'connect_brain');
  return { next: '/onboarding/connect_brain' };
}

async function readSchema(workspaceId: string): Promise<DiscoveredSchema> {
  try {
    return await discoverSchema(await readOnlyUrlFor(workspaceId), { sampleRows: 0 });
  } catch (error) {
    logger.error('ontology.discovery_failed', {
      workspace_id: workspaceId,
      error: (error as Error).name,
      code: (error as { code?: string }).code,
    });
    throw new HttpError(
      502,
      'We could not read your database just now. Check it is reachable, or reconnect it in step 1.',
    );
  }
}

async function requireSupabase(workspaceId: string): Promise<SupabaseDraft> {
  const supabase = await getSupabaseDraft(workspaceId);
  if (!supabase) throw new HttpError(409, 'Connect your database first.');
  return supabase;
}

function remember(history: Ontology[], version: Ontology): Ontology[] {
  return [...history, version].slice(-MAX_HISTORY);
}

function flagsOf(tables: { name: string; columns: { name: string; flag: ColumnFlag }[] }[]) {
  return Object.fromEntries(
    tables.flatMap((t) => t.columns.map((c) => [`${t.name}.${c.name}`, c.flag] as const)),
  );
}
