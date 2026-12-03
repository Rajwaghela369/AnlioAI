import { deleteDatasetByName, deleteOntology, type CogneeConnection } from '@/lib/cognee/client';
import { brainOfWorkspace } from '@/lib/cognee/connection';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { revokeNotionToken } from '@/lib/notion/deletion';
import { deleteSessionTraces } from '@/lib/observability/langfuse';
import { openCredential, workspaceHash } from './service';
import type { PrismaClient, ResourceKind, Workspace } from '@/generated/prisma/client';

// Rules: a step reports `skipped` only when a read proved nothing was there,
// and every step is safe to repeat. The client's own Notion pages stay theirs.

export const DELETION_STEPS = [
  'freeze',
  'revoke_notion',
  // Before `keys`: deleting the brain's data needs the business's Cognee key.
  'cognee',
  'keys',
  'uploads',
  'checkpoints',
  'langfuse',
  'register',
] as const;

export type DeletionStepName = (typeof DELETION_STEPS)[number];

export const MAX_ATTEMPTS = 5;

/** Time a claimed workspace is left alone before another sweeper may take it over. */
export const CLAIM_LEASE_MS = 5 * 60_000;

/** 1, 4, 9, 16, 25 minutes between attempts, capped at 30. */
export function retryDelayMs(attempts: number): number {
  return Math.min(attempts * attempts, 30) * 60_000;
}

export function retryDueAfterMs(attempts: number): number {
  return attempts === 0 ? CLAIM_LEASE_MS : Math.max(retryDelayMs(attempts), CLAIM_LEASE_MS);
}

export type DeletionAdapters = {
  revokeNotionToken: (token: string) => Promise<void>;
  deleteUpload: (ref: string) => Promise<void>;
  deleteCogneeDataset: (brain: CogneeConnection, name: string) => Promise<'deleted' | 'absent'>;
  deleteCogneeOntology: (brain: CogneeConnection, key: string) => Promise<'deleted' | 'absent'>;
  deleteCheckpointThread: (threadId: string) => Promise<void>;
  deleteLangfuseTraces: (workspaceId: string) => Promise<number>;
};

/** Fails loudly when a resource exists but its deletion isn't built yet. */
function notYet(what: string): never {
  throw new Error(`${what} is registered but no deletion adapter exists yet`);
}

export const defaultAdapters: DeletionAdapters = {
  revokeNotionToken,
  deleteUpload: () => notYet('An upload'),
  deleteCogneeDataset: (brain, name) => deleteDatasetByName(brain, name),
  deleteCogneeOntology: (brain, key) => deleteOntology(brain, key),
  deleteCheckpointThread: () => notYet('A checkpoint thread'),
  deleteLangfuseTraces: (workspaceId) => deleteSessionTraces(workspaceId),
};

export type StepOutcome = 'done' | 'skipped';
export type RunResult = {
  workspaceId: string;
  status: 'deleted' | 'deletion_failed';
  steps: Record<string, StepOutcome | 'failed'>;
  failedStep?: DeletionStepName;
  error?: string;
};

/** Runs the deletion job for a workspace already marked `deleting`. Resumes where it stopped. */
export async function runDeletion(
  workspaceId: string,
  adapters: DeletionAdapters = defaultAdapters,
): Promise<RunResult> {
  const db = getDb();
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });

  if (!workspace) return { workspaceId, status: 'deleted', steps: {} };
  if (workspace.status === 'onboarding' || workspace.status === 'active') {
    throw new Error('Workspace is still in use; call requestDeletion first');
  }

  await db.deletionStep.createMany({
    data: DELETION_STEPS.map((step) => ({ workspaceId, step })),
    skipDuplicates: true,
  });

  const steps: RunResult['steps'] = {};

  for (const step of DELETION_STEPS) {
    const key = { workspaceId_step: { workspaceId, step } };
    const row = await db.deletionStep.findUniqueOrThrow({ where: key });

    if (row.status === 'done' || row.status === 'skipped') {
      steps[step] = row.status;
      continue;
    }

    try {
      const outcome = await runStep(step, workspace, adapters);
      await db.deletionStep.update({
        where: key,
        data: { status: outcome, attempts: { increment: 1 }, lastError: null },
      });
      steps[step] = outcome;
      logger.info('deletion.step', { workspace_id: workspaceId, step, outcome });
    } catch (error) {
      const message = (error as Error).message;
      const attempts = row.attempts + 1;
      const exhausted = attempts >= MAX_ATTEMPTS;

      await db.deletionStep.update({
        where: key,
        data: { status: 'failed', attempts, lastError: message.slice(0, 500) },
      });
      await db.workspace.update({
        where: { id: workspaceId },
        data: { status: exhausted ? 'deletion_failed' : 'deleting' },
      });

      steps[step] = 'failed';
      logger.error('deletion.step_failed', {
        workspace_id: workspaceId,
        step,
        attempts,
        exhausted,
        error: message,
      });
      return { workspaceId, status: 'deletion_failed', steps, failedStep: step, error: message };
    }
  }

  await finish(db, workspace, steps);
  logger.info('deletion.completed', { workspace_id: workspaceId, end_reason: workspace.endReason });
  return { workspaceId, status: 'deleted', steps };
}

async function runStep(
  step: DeletionStepName,
  workspace: Workspace,
  adapters: DeletionAdapters,
): Promise<StepOutcome> {
  const db = getDb();
  const workspaceId = workspace.id;

  switch (step) {
    case 'freeze': {
      const current = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
      if (current.status === 'onboarding' || current.status === 'active') {
        throw new Error('Workspace went back into use; refusing to delete');
      }
      return 'done';
    }

    case 'revoke_notion': {
      const token = openCredential(workspace, 'notion_token');
      if (!token) return 'skipped';
      await adapters.revokeNotionToken(token);
      return 'done';
    }

    case 'keys': {
      const stored = workspace.supabaseDbUrlEnc || workspace.notionTokenEnc;
      if (!stored && !workspace.cogneeConnectionEnc) return 'skipped';
      await db.workspace.update({
        where: { id: workspaceId },
        data: { supabaseDbUrlEnc: null, notionTokenEnc: null, cogneeConnectionEnc: null },
      });
      return 'done';
    }

    case 'cognee': {
      const refs = await refsFor(workspaceId, 'cognee_dataset');
      const ontologies = await refsFor(workspaceId, 'cognee_ontology');
      if (refs.length === 0 && ontologies.length === 0) return 'skipped';
      const brain = brainOfWorkspace(workspace);
      if (!brain) throw new Error('Cognee data is registered but no Cognee connection is stored');
      let removed = 0;
      for (const ref of refs) {
        if ((await adapters.deleteCogneeDataset(brain, ref)) === 'deleted') removed += 1;
        await clearResource(workspaceId, 'cognee_dataset', ref);
      }
      for (const key of ontologies) {
        if ((await adapters.deleteCogneeOntology(brain, key)) === 'deleted') removed += 1;
        await clearResource(workspaceId, 'cognee_ontology', key);
      }
      return removed === 0 ? 'skipped' : 'done';
    }

    case 'uploads':
      return deleteEach(workspaceId, 'upload', adapters.deleteUpload);

    case 'checkpoints':
      return deleteEach(workspaceId, 'checkpoint_thread', adapters.deleteCheckpointThread);

    case 'langfuse': {
      // Traces are found by workspace ID, since the SDK creates them unregistered.
      const deleted = await adapters.deleteLangfuseTraces(workspaceId);
      await db.workspaceResource.deleteMany({ where: { workspaceId, kind: 'langfuse_session' } });
      return deleted === 0 ? 'skipped' : 'done';
    }

    case 'register': {
      const { count } = await db.workspaceResource.deleteMany({ where: { workspaceId } });
      return count === 0 ? 'skipped' : 'done';
    }
  }
}

async function deleteEach(
  workspaceId: string,
  kind: ResourceKind,
  remove: (ref: string) => Promise<void>,
): Promise<StepOutcome> {
  const refs = await refsFor(workspaceId, kind);
  if (refs.length === 0) return 'skipped';
  for (const ref of refs) {
    await remove(ref);
    await clearResource(workspaceId, kind, ref);
  }
  return 'done';
}

async function refsFor(workspaceId: string, kind: ResourceKind): Promise<string[]> {
  const rows = await getDb().workspaceResource.findMany({
    where: { workspaceId, kind },
    select: { ref: true },
    orderBy: { id: 'asc' },
  });
  return rows.map((r) => r.ref);
}

async function clearResource(workspaceId: string, kind: ResourceKind, ref: string): Promise<void> {
  await getDb().workspaceResource.deleteMany({ where: { workspaceId, kind, ref } });
}

/** Receipt and row deletion in one transaction. */
async function finish(db: PrismaClient, workspace: Workspace, steps: RunResult['steps']) {
  await db.$transaction(async (tx) => {
    await tx.deletionReceipt.upsert({
      where: { workspaceHash: workspaceHash(workspace.id) },
      create: {
        workspaceHash: workspaceHash(workspace.id),
        createdAt: workspace.createdAt,
        deletedAt: new Date(),
        endReason: workspace.endReason ?? 'user_request',
        steps,
      },
      update: {},
    });
    await tx.workspace.delete({ where: { id: workspace.id } });
  });
}
