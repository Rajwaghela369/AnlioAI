import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { suggestOntology } from '@/lib/ontology/draft-agent';
import { mergeSuggestion } from '@/lib/ontology/merge';
import { buildSkeleton } from '@/lib/ontology/skeleton';
import { validateOntology } from '@/lib/ontology/validate';
import { readOnlyUrlFor } from '@/lib/supabase/client';
import { discoverSchema, type DiscoveredSchema } from '@/lib/supabase/discovery';
import { getBriefDraft } from './brief-step';
import type { DesignOntologyView, OntologyDraft } from './ontology-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';
import { getSupabaseDraft } from './supabase-step';
import type { ColumnFlag } from './supabase-types';

export async function getOntologyDraft(workspaceId: string): Promise<OntologyDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.ontology as OntologyDraft | undefined;
  return draft?.ontology && Array.isArray(draft.issues) ? draft : null;
}

export async function getDesignOntologyView(workspaceId: string): Promise<DesignOntologyView> {
  return { draft: await getOntologyDraft(workspaceId) };
}

/** Database structure (code) + names and roles (AI) → checked draft, saved at once. */
export async function createOntologyDraft(workspaceId: string): Promise<OntologyDraft> {
  await requireStepReached(workspaceId, 'design_ontology');
  const supabase = await getSupabaseDraft(workspaceId);
  if (!supabase) throw new HttpError(409, 'Connect your database first.');
  const flags = flagsOf(supabase.tables);

  const schema = await readSchema(workspaceId);
  const skeleton = buildSkeleton(schema, flags);
  const brief = await getBriefDraft(workspaceId);
  const suggestion = await suggestOntology(workspaceId, skeleton, brief);
  const ontology = mergeSuggestion(skeleton, suggestion);
  const issues = validateOntology(ontology, schema, flags);

  const draft: OntologyDraft = { ontology, issues, createdAt: new Date().toISOString() };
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

export async function confirmOntology(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'design_ontology');
  const draft = await getOntologyDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Create the first draft before continuing.');
  if (draft.issues.length > 0) {
    throw new HttpError(409, 'Fix the listed problems before continuing.');
  }
  if (stepIndex(step) < stepIndex('preview_brain')) await goToStep(workspaceId, 'preview_brain');
  return { next: '/onboarding/preview_brain' };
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

function flagsOf(tables: { name: string; columns: { name: string; flag: ColumnFlag }[] }[]) {
  return Object.fromEntries(
    tables.flatMap((t) => t.columns.map((c) => [`${t.name}.${c.name}`, c.flag] as const)),
  );
}
