import { HttpError } from '@/lib/api/http';
import { CogneeError, recallStream } from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { datasetNameFor } from '@/lib/engine/dataset';
import { examplesFor } from '@/lib/engine/examples';
import { buildBrain, latestOntology, syncWorkspace } from '@/lib/engine/sync';
import { logger } from '@/lib/logging/logger';
import { activateWorkspace } from '@/lib/workspace/service';
import type { BuildDraft, BuildView } from './build-types';
import { getOnboarding, requireStepReached, saveDraft } from './state';

/** A build older than this was cut off (e.g. a server restart) and counts as failed. */
const STALE_MS = 25 * 60_000;

export async function getBuildDraft(workspaceId: string): Promise<BuildDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.build as BuildDraft | undefined;
  if (!draft?.status) return null;
  const stale = Date.now() - Date.parse(draft.startedAt) > STALE_MS;
  if (draft.status === 'building' && stale) {
    return {
      ...draft,
      status: 'failed',
      stage: 'failed',
      error: 'The build was interrupted. Please try again.',
    };
  }
  return { ...draft, examples: draft.examples ?? [] };
}

export async function getBuildView(workspaceId: string): Promise<BuildView> {
  return { draft: await getBuildDraft(workspaceId) };
}

/** Saves a "building" draft; the returned function does the slow part after the response. */
export async function startBuild(workspaceId: string): Promise<() => Promise<void>> {
  const current = await getBuildDraft(workspaceId);
  if (current?.status === 'building')
    throw new HttpError(409, 'Your brain is already being built.');
  const draft: BuildDraft = {
    status: 'building',
    stage: 'reading',
    startedAt: new Date().toISOString(),
    examples: [],
  };
  await saveDraft(workspaceId, 'build', draft);
  logger.info('build.started', { workspace_id: workspaceId });
  return () => runBuild(workspaceId);
}

export async function retryBuild(
  workspaceId: string,
): Promise<{ draft: BuildDraft; run: () => Promise<void> }> {
  await requireStepReached(workspaceId, 'build');
  const current = await getBuildDraft(workspaceId);
  if (current?.status === 'ready') throw new HttpError(409, 'Your brain is already built.');
  const run = await startBuild(workspaceId);
  return { draft: (await getBuildDraft(workspaceId))!, run };
}

/** Reads all records, adds the new ones to the brain and builds the graph with the owner's map. */
async function runBuild(workspaceId: string) {
  const started = Date.now();
  const update = async (change: Partial<BuildDraft>) => {
    const current = await getBuildDraft(workspaceId);
    if (current) await saveDraft(workspaceId, 'build', { ...current, ...change });
  };

  try {
    const sync = await syncWorkspace(workspaceId, (added, pending) =>
      update({ stage: 'adding', added, pending }),
    );
    if (sync.documents === 0) {
      throw new HttpError(
        422,
        'We found no records to build from. Check that your tables have data.',
      );
    }
    const examples = examplesFor(await latestOntology(workspaceId), sync.records);
    await update({ stage: 'building', documents: sync.documents, added: sync.added, examples });

    // Always cognify: a retry after a failed build has nothing new to add but still needs the graph.
    await buildBrain(workspaceId);

    await update({ status: 'ready', stage: 'ready', finishedAt: new Date().toISOString() });
    logger.info('build.finished', {
      workspace_id: workspaceId,
      ms: Date.now() - started,
      documents: sync.documents,
      added: sync.added,
    });
  } catch (error) {
    logger.error('build.failed', {
      workspace_id: workspaceId,
      ms: Date.now() - started,
      error: (error as Error).name,
      status: (error as { status?: number }).status,
      code: (error as { code?: string }).code,
    });
    await update({
      status: 'failed',
      stage: 'failed',
      finishedAt: new Date().toISOString(),
      error: toPlainMessage(error),
    }).catch((saveError) =>
      logger.error('build.status_save_failed', {
        workspace_id: workspaceId,
        error: (saveError as Error).name,
      }),
    );
  }
}

/** Finishes onboarding. Example questions quote records, so they are cleared here. */
export async function goLive(workspaceId: string): Promise<{ next: string }> {
  await requireStepReached(workspaceId, 'build');
  const draft = await getBuildDraft(workspaceId);
  if (draft?.status !== 'ready') throw new HttpError(409, 'Build your brain first.');
  await saveDraft(workspaceId, 'build', { ...draft, examples: [] });
  await activateWorkspace(workspaceId);
  logger.info('build.went_live', { workspace_id: workspaceId });
  return { next: '/home' };
}

function toPlainMessage(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  if (error instanceof CogneeError) {
    return 'Your Cognee could not build the brain just now. Please try again in a few minutes.';
  }
  if (typeof (error as { code?: unknown }).code === 'string') {
    return 'We could not read your database just now. Check it is reachable, then try again.';
  }
  return 'Something went wrong while building your brain. Please try again.';
}

/** Streams the real brain's answer. Nothing is stored: questions and answers stay in the browser. */
export async function askBrain(workspaceId: string, question: string): Promise<ReadableStream> {
  await requireStepReached(workspaceId, 'build');
  const draft = await getBuildDraft(workspaceId);
  if (draft?.status !== 'ready') throw new HttpError(409, 'Build your brain first.');
  const brain = await brainFor(workspaceId);
  const pieces = recallStream(brain, { dataset: datasetNameFor(workspaceId), query: question });

  // The first piece is awaited here, so a failure still becomes a normal { error } response.
  const started = Date.now();
  const first = await pieces.next().catch((error: unknown) => {
    logger.error('build.ask_failed', {
      workspace_id: workspaceId,
      error: (error as Error).name,
      status: (error as { status?: number }).status,
    });
    throw new HttpError(502, 'Your brain did not answer just now. Please try again.');
  });

  const encoder = new TextEncoder();
  let chars = 0;
  let gone = false;
  return new ReadableStream({
    cancel() {
      gone = true;
    },
    async start(controller) {
      const send = (text: string) => {
        if (!gone) controller.enqueue(encoder.encode(text));
      };
      try {
        if (!first.done) {
          chars += first.value.length;
          send(first.value);
        }
        for await (const piece of pieces) {
          if (gone) break;
          chars += piece.length;
          send(piece);
        }
        if (chars === 0) send('No answer.');
        logger.info('build.asked', {
          workspace_id: workspaceId,
          ms: Date.now() - started,
          answer_chars: chars,
        });
      } catch (error) {
        logger.error('build.ask_stream_failed', {
          workspace_id: workspaceId,
          error: (error as Error).name,
        });
        send('\n\n[The answer was cut off. Please ask again.]');
      } finally {
        if (!gone) controller.close();
      }
    },
  });
}
