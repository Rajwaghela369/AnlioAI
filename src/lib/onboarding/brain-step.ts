import { HttpError } from '@/lib/api/http';
import {
  CogneeError,
  deleteOntology,
  listDatasets,
  uploadOntology,
  type CogneeConnection,
} from '@/lib/cognee/client';
import { parseCogneeUrl } from '@/lib/cognee/connection';
import { logger } from '@/lib/logging/logger';
import { setCredential } from '@/lib/workspace/service';
import type { BrainDraft, ConnectBrainView } from './brain-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';

/** A tiny ontology used only to prove the key may write; deleted straight away. */
const CHECK_TURTLE =
  '@prefix owl: <http://www.w3.org/2002/07/owl#> .\n<https://anlio.ai/check> a owl:Ontology .\n';

export async function getBrainDraft(workspaceId: string): Promise<BrainDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.brain as BrainDraft | undefined;
  return draft?.host ? draft : null;
}

export async function getConnectBrainView(workspaceId: string): Promise<ConnectBrainView> {
  return { draft: await getBrainDraft(workspaceId) };
}

/** Checks the URL, that the key is accepted and may write, then stores it encrypted. */
export async function connectBrain(
  workspaceId: string,
  rawUrl: string,
  apiKey: string,
): Promise<BrainDraft> {
  await requireStepReached(workspaceId, 'connect_brain');
  const brain: CogneeConnection = { baseUrl: parseCogneeUrl(rawUrl), apiKey };

  const datasets = await check(workspaceId, 'read', () => listDatasets(brain));
  const key = `anlio-check-${workspaceId}`;
  await check(workspaceId, 'write', async () => {
    await uploadOntology(brain, { key, turtle: CHECK_TURTLE, description: 'Connection check' });
    await deleteOntology(brain, key);
  });

  await setCredential(workspaceId, 'cognee_connection', JSON.stringify(brain));
  const draft: BrainDraft = {
    host: new URL(brain.baseUrl).host,
    connectedAt: new Date().toISOString(),
    datasets: datasets.length,
  };
  await saveDraft(workspaceId, 'brain', draft);
  logger.info('onboarding.brain_connected', {
    workspace_id: workspaceId,
    datasets: datasets.length,
  });
  return draft;
}

export async function confirmBrain(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'connect_brain');
  if (!(await getBrainDraft(workspaceId))) {
    throw new HttpError(409, 'Connect your Cognee brain first.');
  }
  if (stepIndex(step) < stepIndex('connect_notion')) await goToStep(workspaceId, 'connect_notion');
  return { next: '/onboarding/connect_notion' };
}

/** Runs one connection check and turns Cognee failures into plain messages. */
async function check<T>(workspaceId: string, stage: 'read' | 'write', run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    const status = error instanceof CogneeError ? error.status : undefined;
    logger.warn('onboarding.brain_check_failed', {
      workspace_id: workspaceId,
      stage,
      status,
      error: (error as Error).name,
    });
    if (status === 401 || status === 403) {
      throw new HttpError(
        400,
        stage === 'read'
          ? 'Cognee did not accept this API key. Check you copied all of it.'
          : 'This API key can read but not write. Create a key with full access.',
      );
    }
    if (status === 404) {
      throw new HttpError(400, 'That address is not a Cognee Cloud API. Copy the "API base URL".');
    }
    if (status === undefined) {
      throw new HttpError(
        502,
        'We could not reach that Cognee address. Check the URL and try again.',
      );
    }
    throw new HttpError(502, 'Cognee had a problem just now. Please try again in a minute.');
  }
}
