import { HttpError } from '@/lib/api/http';
import {
  addTexts,
  CogneeError,
  cognify,
  deleteDatasetByName,
  deleteOntology,
  recall,
  recallText,
  uploadOntology,
  waitForCognify,
  type CogneeConnection,
} from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { getDb } from '@/lib/db/client';
import { readSample, type RecordsByType } from '@/lib/engine/read';
import { renderDocuments, type MemoryDocument } from '@/lib/engine/render';
import { logger } from '@/lib/logging/logger';
import { compileForCognee, type CompiledOntology } from '@/lib/ontology/compile-cognee';
import type { EntityType, Ontology } from '@/lib/ontology/schema';
import { readOnlyUrlFor, withReadOnlyClient } from '@/lib/supabase/client';
import { registerResource } from '@/lib/workspace/service';
import { getOntologyDraft } from './ontology-step';
import type { BrainStage, PreviewBrainView, PreviewDraft } from './preview-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';

const MAX_DOCS = 30;
const MAX_ANSWERS = 10;
const BUILD_LIMIT_MS = 15 * 60_000;
/** A build older than this was cut off (e.g. a server restart) and counts as failed. */
const STALE_MS = 25 * 60_000;

const previewDataset = (workspaceId: string) => `preview-${workspaceId}`;
const previewOntologyKey = (workspaceId: string) => `anlio-${workspaceId}-preview`;

export async function getPreviewDraft(workspaceId: string): Promise<PreviewDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.preview as PreviewDraft | undefined;
  // Drafts from the earlier two-brain preview have no `stage`; they start fresh.
  if (!draft?.status || !draft.stage) return null;
  const stale = Date.now() - Date.parse(draft.startedAt) > STALE_MS;
  if (draft.status === 'building' && stale) {
    return {
      ...draft,
      status: 'failed',
      stage: 'failed',
      error: 'The build was interrupted. Please try again.',
    };
  }
  return { ...draft, answers: draft.answers ?? [], examples: draft.examples ?? [] };
}

export async function getPreviewBrainView(workspaceId: string): Promise<PreviewBrainView> {
  return { draft: await getPreviewDraft(workspaceId) };
}

/**
 * Checks everything and saves a "building" draft. The returned `run` does the slow part
 * (sample → one test brain built with the owner's map) and runs after the response is sent.
 */
export async function startPreviewBuild(
  workspaceId: string,
): Promise<{ draft: PreviewDraft; run: () => Promise<void> }> {
  await requireStepReached(workspaceId, 'preview_brain');
  const current = await getPreviewDraft(workspaceId);
  if (current?.status === 'building') {
    throw new HttpError(409, 'The preview is already being built.');
  }
  const ontologyDraft = await getOntologyDraft(workspaceId);
  if (!ontologyDraft) throw new HttpError(409, 'Design the ontology first.');
  const brain = await brainFor(workspaceId);
  // Compiled fresh, so an older saved form never reaches Cognee.
  const compiled = compileForCognee(ontologyDraft.ontology);

  const draft: PreviewDraft = {
    status: 'building',
    stage: 'pending',
    startedAt: new Date().toISOString(),
    records: 0,
    examples: [],
    answers: [],
  };
  await saveDraft(workspaceId, 'preview', draft);
  logger.info('preview.build_started', { workspace_id: workspaceId });
  return { draft, run: () => runBuild(workspaceId, brain, ontologyDraft.ontology, compiled) };
}

async function runBuild(
  workspaceId: string,
  brain: CogneeConnection,
  ontology: Ontology,
  compiled: CompiledOntology,
) {
  const started = Date.now();
  const update = async (change: Partial<PreviewDraft>) => {
    const current = await getPreviewDraft(workspaceId);
    if (current) await saveDraft(workspaceId, 'preview', { ...current, ...change });
  };

  try {
    const sample = await readPreviewSample(workspaceId, ontology);
    const docs = renderDocuments(ontology, sample).slice(0, MAX_DOCS);
    if (docs.length === 0) {
      throw new HttpError(422, 'We found no records to preview. Check that your tables have data.');
    }
    await update({ records: docs.length, examples: exampleQuestions(ontology, sample) });
    await buildBrain(workspaceId, brain, docs, compiled, (stage) => update({ stage }));

    await update({ status: 'ready', stage: 'ready', finishedAt: new Date().toISOString() });
    logger.info('preview.build_finished', {
      workspace_id: workspaceId,
      ms: Date.now() - started,
      documents: docs.length,
    });
  } catch (error) {
    logger.error('preview.build_failed', {
      workspace_id: workspaceId,
      ms: Date.now() - started,
      error: (error as Error).name,
      status: (error as { status?: number }).status,
    });
    await update({
      status: 'failed',
      stage: 'failed',
      finishedAt: new Date().toISOString(),
      error: toPlainMessage(error),
    }).catch((saveError) =>
      logger.error('preview.status_save_failed', {
        workspace_id: workspaceId,
        error: (saveError as Error).name,
      }),
    );
  }
}

async function readPreviewSample(workspaceId: string, ontology: Ontology) {
  try {
    const url = await readOnlyUrlFor(workspaceId);
    return await withReadOnlyClient(url, (client) =>
      readSample(client, ontology, { customers: 3, perType: 5 }),
    );
  } catch (error) {
    logger.error('preview.sample_failed', {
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

/** One test brain: the sample, the owner's ontology file and the map's extraction prompt. */
async function buildBrain(
  workspaceId: string,
  brain: CogneeConnection,
  docs: MemoryDocument[],
  compiled: CompiledOntology,
  setStage: (stage: BrainStage) => Promise<void>,
) {
  const dataset = previewDataset(workspaceId);
  const key = previewOntologyKey(workspaceId);

  await setStage('adding');
  // A rebuild starts from an empty test brain.
  await deleteDatasetByName(brain, dataset);
  await registerResource(workspaceId, 'cognee_dataset', dataset);
  await addTexts(brain, { dataset, texts: docs.map((d) => d.text) });

  await deleteOntology(brain, key);
  await registerResource(workspaceId, 'cognee_ontology', key);
  await uploadOntology(brain, {
    key,
    turtle: compiled.ontologyTurtle,
    description: 'Onboarding preview',
  });

  await setStage('building');
  const { datasetId } = await cognify(brain, {
    dataset,
    ontologyKeys: [key],
    customPrompt: compiled.extractionPrompt,
  });
  await waitForCognify(brain, datasetId, { timeoutMs: BUILD_LIMIT_MS, intervalMs: 5_000 });
}

/** Asks the test brain a question. */
export async function askPreview(workspaceId: string, question: string): Promise<PreviewDraft> {
  await requireStepReached(workspaceId, 'preview_brain');
  const draft = await getPreviewDraft(workspaceId);
  if (draft?.status !== 'ready') throw new HttpError(409, 'Build the preview brain first.');

  const brain = await brainFor(workspaceId);
  const started = Date.now();
  let answer: string;
  try {
    const result = await recall(brain, { dataset: previewDataset(workspaceId), query: question });
    answer = recallText(result).trim() || 'No answer.';
  } catch (error) {
    logger.error('preview.ask_failed', {
      workspace_id: workspaceId,
      error: (error as Error).name,
      status: (error as { status?: number }).status,
    });
    throw new HttpError(502, 'The brain did not answer just now. Please try again.');
  }

  const next: PreviewDraft = {
    ...draft,
    answers: [...draft.answers, { question, answer, at: new Date().toISOString() }].slice(
      -MAX_ANSWERS,
    ),
  };
  await saveDraft(workspaceId, 'preview', next);
  logger.info('preview.asked', {
    workspace_id: workspaceId,
    ms: Date.now() - started,
    answer_chars: answer.length,
  });
  return next;
}

/** Deletes the test brain (best effort) and moves on. */
export async function confirmPreview(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'preview_brain');
  const draft = await getPreviewDraft(workspaceId);
  if (draft?.status !== 'ready') throw new HttpError(409, 'Build the preview brain first.');

  await cleanupPreview(workspaceId);
  // Answers and example questions quote records; they leave with the test brain.
  await saveDraft(workspaceId, 'preview', { ...draft, answers: [], examples: [] });
  if (stepIndex(step) < stepIndex('connect_notion')) await goToStep(workspaceId, 'connect_notion');
  return { next: '/onboarding/connect_notion' };
}

/** Leftovers stay registered, so workspace deletion still removes them. */
async function cleanupPreview(workspaceId: string) {
  const brain = await brainFor(workspaceId);
  const targets = [
    { kind: 'cognee_dataset' as const, ref: previewDataset(workspaceId) },
    { kind: 'cognee_ontology' as const, ref: previewOntologyKey(workspaceId) },
  ];
  for (const target of targets) {
    try {
      if (target.kind === 'cognee_dataset') await deleteDatasetByName(brain, target.ref);
      else await deleteOntology(brain, target.ref);
      await getDb().workspaceResource.deleteMany({ where: { workspaceId, ...target } });
    } catch (error) {
      logger.error('preview.cleanup_failed', {
        workspace_id: workspaceId,
        kind: target.kind,
        error: (error as Error).name,
      });
    }
  }
  logger.info('preview.cleaned_up', { workspace_id: workspaceId });
}

/** Questions about records that are really in the sample, so the brain can answer them. */
export function exampleQuestions(ontology: Ontology, sample: RecordsByType): string[] {
  const label = (type: EntityType) =>
    type.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const idOf = (type: EntityType) => {
    const row = sample.get(type.name)?.[0];
    const value = row?.[type.displayKey ?? type.key];
    return value == null ? undefined : String(value);
  };
  const questions: string[] = [];
  const customer = ontology.types.find((t) => t.role === 'Customer');
  const customerId = customer && idOf(customer);

  if (customer && customerId) {
    questions.push(`What do you know about ${label(customer)} ${customerId}?`);
    for (const r of ontology.relations.filter((r) => r.from === customer.name)) {
      const target = ontology.types.find((t) => t.name === r.to);
      if (target)
        questions.push(`Which ${label(target)} does ${label(customer)} ${customerId} have?`);
    }
  }
  for (const type of ontology.types.filter((t) => t.role === 'Subject')) {
    const id = type.displayKey ? idOf(type) : undefined;
    const hasStatus = type.fields.some((f) => f.column === 'status');
    if (id && hasStatus) questions.push(`What is the status of ${label(type)} ${id}?`);
    else if (customerId)
      questions.push(`Which ${label(type)}s does ${label(customer!)} ${customerId} have?`);
  }
  return [...new Set(questions)].slice(0, 5);
}

function toPlainMessage(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  if (error instanceof CogneeError) {
    return 'The brain service could not build the preview right now. Please try again in a few minutes.';
  }
  return 'Something went wrong while building the preview. Please try again.';
}
