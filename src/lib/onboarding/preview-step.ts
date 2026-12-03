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
} from '@/lib/cognee/client';
import { getDb } from '@/lib/db/client';
import { readSample, type RecordsByType } from '@/lib/engine/read';
import { renderDocuments, type MemoryDocument } from '@/lib/engine/render';
import { logger } from '@/lib/logging/logger';
import { compileForCognee, type CompiledOntology } from '@/lib/ontology/compile-cognee';
import type { EntityType, Ontology } from '@/lib/ontology/schema';
import { readOnlyUrlFor, withReadOnlyClient } from '@/lib/supabase/client';
import { registerResource } from '@/lib/workspace/service';
import { getOntologyDraft } from './ontology-step';
import type { BrainStatus, PreviewBrainView, PreviewDraft, PreviewVariant } from './preview-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';

const VARIANTS: PreviewVariant[] = ['default', 'compiled'];
const MAX_DOCS = 30;
const MAX_ANSWERS = 10;
const BUILD_LIMIT_MS = 15 * 60_000;
/** A build older than this was cut off (e.g. a server restart) and counts as failed. */
const STALE_MS = 25 * 60_000;

export const previewDataset = (workspaceId: string, variant: PreviewVariant) =>
  `preview-${workspaceId}-${variant}`;
const previewOntologyKey = (workspaceId: string) => `anlio-${workspaceId}-preview`;

export async function getPreviewDraft(workspaceId: string): Promise<PreviewDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.preview as PreviewDraft | undefined;
  if (!draft?.status || !draft.brains) return null;
  const stale = Date.now() - Date.parse(draft.startedAt) > STALE_MS;
  if (draft.status === 'building' && stale) {
    return { ...draft, status: 'failed', error: 'The build was interrupted. Please try again.' };
  }
  return { ...draft, answers: draft.answers ?? [], examples: draft.examples ?? [] };
}

export async function getPreviewBrainView(workspaceId: string): Promise<PreviewBrainView> {
  return { draft: await getPreviewDraft(workspaceId) };
}

/**
 * Checks everything and saves a "building" draft. The returned `run` does the slow part
 * (sample → two test brains in Cognee) and is meant to run after the response is sent.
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
  // Compiled fresh, so an older saved form never reaches Cognee.
  const compiled = compileForCognee(ontologyDraft.ontology);

  const draft: PreviewDraft = {
    status: 'building',
    startedAt: new Date().toISOString(),
    records: 0,
    brains: { default: 'pending', compiled: 'pending' },
    examples: [],
    answers: [],
  };
  await saveDraft(workspaceId, 'preview', draft);
  logger.info('preview.build_started', { workspace_id: workspaceId });
  return { draft, run: () => runBuild(workspaceId, ontologyDraft.ontology, compiled) };
}

async function runBuild(workspaceId: string, ontology: Ontology, compiled: CompiledOntology) {
  const started = Date.now();
  // Both brains report progress at once; updates run one after another so none is lost.
  let chain: Promise<unknown> = Promise.resolve();
  const update = (change: (d: PreviewDraft) => PreviewDraft) => {
    chain = chain.then(async () => {
      const current = await getPreviewDraft(workspaceId);
      if (current) await saveDraft(workspaceId, 'preview', change(current));
    });
    return chain;
  };
  const setBrain = (variant: PreviewVariant, status: BrainStatus) =>
    update((d) => ({ ...d, brains: { ...d.brains, [variant]: status } }));

  try {
    const sample = await readPreviewSample(workspaceId, ontology);
    const docs = renderDocuments(ontology, sample).slice(0, MAX_DOCS);
    if (docs.length === 0) {
      throw new HttpError(422, 'We found no records to preview. Check that your tables have data.');
    }
    await update((d) => ({
      ...d,
      records: docs.length,
      examples: exampleQuestions(ontology, sample),
    }));

    const results = await Promise.allSettled(
      VARIANTS.map((variant) => buildVariant(workspaceId, variant, docs, compiled, setBrain)),
    );
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length > 0) throw (failed[0] as PromiseRejectedResult).reason;

    await update((d) => ({ ...d, status: 'ready', finishedAt: new Date().toISOString() }));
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
    await update((d) => ({
      ...d,
      status: 'failed',
      finishedAt: new Date().toISOString(),
      error: toPlainMessage(error),
    })).catch((saveError) =>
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

async function buildVariant(
  workspaceId: string,
  variant: PreviewVariant,
  docs: MemoryDocument[],
  compiled: CompiledOntology,
  setBrain: (variant: PreviewVariant, status: BrainStatus) => Promise<unknown>,
) {
  const dataset = previewDataset(workspaceId, variant);
  try {
    await setBrain(variant, 'adding');
    // A rebuild starts from an empty test brain.
    await deleteDatasetByName(dataset);
    await registerResource(workspaceId, 'cognee_dataset', dataset);
    await addTexts({ dataset, texts: docs.map((d) => d.text) });

    let ontologyKeys: string[] | undefined;
    if (variant === 'compiled') {
      const key = previewOntologyKey(workspaceId);
      await deleteOntology(key);
      await registerResource(workspaceId, 'cognee_ontology', key);
      await uploadOntology({
        key,
        turtle: compiled.ontologyTurtle,
        description: 'Onboarding preview',
      });
      ontologyKeys = [key];
    }

    await setBrain(variant, 'building');
    const { datasetId } = await cognify({
      dataset,
      customPrompt: variant === 'compiled' ? compiled.extractionPrompt : undefined,
      ontologyKeys,
    });
    await waitForCognify(datasetId, { timeoutMs: BUILD_LIMIT_MS, intervalMs: 5_000 });
    await setBrain(variant, 'ready');
  } catch (error) {
    logger.error('preview.brain_failed', {
      workspace_id: workspaceId,
      variant,
      error: (error as Error).name,
      status: (error as { status?: number }).status,
    });
    await setBrain(variant, 'failed');
    throw error;
  }
}

/** Asks both test brains the same question. */
export async function askPreview(workspaceId: string, question: string): Promise<PreviewDraft> {
  await requireStepReached(workspaceId, 'preview_brain');
  const draft = await getPreviewDraft(workspaceId);
  if (draft?.status !== 'ready') throw new HttpError(409, 'Build the preview brain first.');

  const started = Date.now();
  const [defaultAnswer, compiledAnswer] = await Promise.all(
    VARIANTS.map(async (variant) => {
      try {
        const result = await recall({
          dataset: previewDataset(workspaceId, variant),
          query: question,
        });
        return recallText(result).trim() || 'No answer.';
      } catch (error) {
        logger.error('preview.ask_failed', {
          workspace_id: workspaceId,
          variant,
          error: (error as Error).name,
          status: (error as { status?: number }).status,
        });
        throw new HttpError(502, 'The brain did not answer just now. Please try again.');
      }
    }),
  );

  const next: PreviewDraft = {
    ...draft,
    answers: [
      ...draft.answers,
      {
        question,
        default: defaultAnswer!,
        compiled: compiledAnswer!,
        at: new Date().toISOString(),
      },
    ].slice(-MAX_ANSWERS),
  };
  await saveDraft(workspaceId, 'preview', next);
  logger.info('preview.asked', {
    workspace_id: workspaceId,
    ms: Date.now() - started,
    default_chars: defaultAnswer!.length,
    compiled_chars: compiledAnswer!.length,
  });
  return next;
}

/** Saves the owner's verdict; the real brain will be built the same way. */
export async function choosePreview(
  workspaceId: string,
  choice: PreviewVariant,
): Promise<PreviewDraft> {
  await requireStepReached(workspaceId, 'preview_brain');
  const draft = await getPreviewDraft(workspaceId);
  if (draft?.status !== 'ready' || draft.answers.length === 0) {
    throw new HttpError(409, 'Ask at least one question first.');
  }
  const ontologyDraft = await getOntologyDraft(workspaceId);
  if (!ontologyDraft) throw new HttpError(409, 'Design the ontology first.');

  const next = { ...draft, choice };
  await saveDraft(workspaceId, 'preview', next);
  await saveDraft(workspaceId, 'ontology', {
    ...ontologyDraft,
    useCompiledInBrain: choice === 'compiled',
  });
  logger.info('preview.chosen', { workspace_id: workspaceId, choice });
  return next;
}

/** Deletes the test brains (best effort) and moves on. */
export async function confirmPreview(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'preview_brain');
  const draft = await getPreviewDraft(workspaceId);
  if (!draft?.choice) throw new HttpError(409, 'Pick which brain answered better first.');

  await cleanupPreview(workspaceId);
  if (stepIndex(step) < stepIndex('connect_notion')) await goToStep(workspaceId, 'connect_notion');
  return { next: '/onboarding/connect_notion' };
}

/** Leftovers stay registered, so workspace deletion still removes them. */
async function cleanupPreview(workspaceId: string) {
  const targets = [
    ...VARIANTS.map((v) => ({
      kind: 'cognee_dataset' as const,
      ref: previewDataset(workspaceId, v),
    })),
    { kind: 'cognee_ontology' as const, ref: previewOntologyKey(workspaceId) },
  ];
  for (const target of targets) {
    try {
      if (target.kind === 'cognee_dataset') await deleteDatasetByName(target.ref);
      else await deleteOntology(target.ref);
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

/** Questions about records that are really in the sample, so both brains can answer. */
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
