import { deleteDatasetByName } from '@/lib/cognee/client';
import { deleteNotionPage, revokeNotionToken } from '@/lib/notion/deletion';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { deleteSessionTraces } from '@/lib/observability/langfuse';
import { sessionHash } from '@/lib/session/service';
import type { PrismaClient, ResourceKind, Session } from '@/generated/prisma/client';

/**
 * The deletion job.
 *
 * This is what turns the session store from a schema into a promise. A session
 * registered everything it created; this walks that register and removes it,
 * recording each step so an interrupted run resumes instead of starting over.
 *
 * Two rules shape the whole file:
 *
 * 1. **A step may only report `skipped` when a read proved there was nothing
 *    to do.** Never on a 404, never on an error, never because a capability is
 *    missing. A step that silently passes while data remains would make the
 *    deletion receipt a lie, which is worse than a visible failure.
 * 2. **Every step is safe to repeat**, because retries and resumed runs will
 *    repeat them.
 */

/** The ordered steps, from the plan. The register goes last: it is the map. */
export const DELETION_STEPS = [
  'freeze',
  'revoke_notion',
  'notion_pages',
  'keys',
  'cognee',
  'uploads',
  'checkpoints',
  'langfuse',
  'register',
] as const;

export type DeletionStepName = (typeof DELETION_STEPS)[number];

export const MAX_ATTEMPTS = 5;

/**
 * How long a claimed session is left alone before another sweeper may take it
 * over. It covers the gap between "claimed" and "first step recorded": without
 * it a worker that died in that window would strand the session, and a second
 * sweeper running in the same instant would claim a session already in hand.
 */
export const CLAIM_LEASE_MS = 5 * 60_000;

/** Growing waits between attempts: 1, 4, 9, 16, 25 minutes, capped at 30. */
export function retryDelayMs(attempts: number): number {
  return Math.min(attempts * attempts, 30) * 60_000;
}

/**
 * How long to wait before a claimed-or-failed session may be picked up again.
 * With no attempt recorded yet, that is the claim lease rather than nothing.
 */
export function retryDueAfterMs(attempts: number): number {
  return attempts === 0 ? CLAIM_LEASE_MS : Math.max(retryDelayMs(attempts), CLAIM_LEASE_MS);
}

/**
 * The outside world, injected so the job can be tested without touching real
 * services, and so the steps that need capabilities we do not have yet fail
 * loudly rather than quietly.
 *
 * Uploads and checkpoints arrive in later phases. Until then their default
 * implementations throw — but only if something of that kind is actually
 * registered. A session that never created an upload skips the step on the
 * strength of an empty register, which is a read, not an assumption.
 */
export type DeletionAdapters = {
  revokeNotionToken: (session: Session) => Promise<void>;
  deleteNotionPage: (session: Session, ref: string) => Promise<void>;
  deleteUpload: (session: Session, ref: string) => Promise<void>;
  deleteCogneeDataset: (name: string) => Promise<'deleted' | 'absent'>;
  deleteCheckpointThread: (threadId: string) => Promise<void>;
  deleteLangfuseTraces: (sessionId: string) => Promise<number>;
};

function notYet(what: string): never {
  throw new Error(
    `${what} is registered for this session but no adapter is wired yet. ` +
      'Refusing to mark the step done: the resource would be left behind.',
  );
}

export const defaultAdapters: DeletionAdapters = {
  revokeNotionToken,
  deleteNotionPage,
  deleteUpload: () => notYet('An upload'),
  deleteCogneeDataset: (name) => deleteDatasetByName(name),
  deleteCheckpointThread: async (threadId) => {
    // The LangGraph checkpointer tables arrive with the front-line agent in
    // Phase 3. Until they exist, a registered thread cannot be removed.
    notYet(`A checkpoint thread (${threadId})`);
  },
  deleteLangfuseTraces: (sessionId) => deleteSessionTraces(sessionId),
};

export type StepOutcome = 'done' | 'skipped';
export type RunResult = {
  sessionId: string;
  status: 'deleted' | 'deletion_failed';
  steps: Record<string, StepOutcome | 'failed'>;
  failedStep?: DeletionStepName;
  error?: string;
};

/**
 * Runs the deletion job for one session.
 *
 * Assumes the session is already `deleting` — `requestDeletion` or the sweeper
 * does that, and from that moment no request with this session is served, so
 * nothing new can be created while this runs.
 */
export async function runDeletion(
  sessionId: string,
  adapters: DeletionAdapters = defaultAdapters,
): Promise<RunResult> {
  const db = getDb();
  const session = await db.session.findUnique({ where: { id: sessionId } });

  if (!session) {
    // Already fully deleted, including its row. Nothing left to do.
    return { sessionId, status: 'deleted', steps: {} };
  }

  if (session.status === 'active') {
    throw new Error('Session is still active; call requestDeletion before runDeletion');
  }

  await ensureStepRows(db, sessionId);

  const steps: RunResult['steps'] = {};

  for (const step of DELETION_STEPS) {
    const row = await db.deletionStep.findUniqueOrThrow({
      where: { sessionId_step: { sessionId, step } },
    });

    if (row.status === 'done' || row.status === 'skipped') {
      steps[step] = row.status;
      continue;
    }

    try {
      const outcome = await runStep(step, session, adapters);

      await db.deletionStep.update({
        where: { sessionId_step: { sessionId, step } },
        data: { status: outcome, attempts: { increment: 1 }, lastError: null },
      });

      steps[step] = outcome;
      logger.info('deletion.step', { session_id: sessionId, step, outcome });
    } catch (error) {
      const message = (error as Error).message;
      const attempts = row.attempts + 1;

      await db.deletionStep.update({
        where: { sessionId_step: { sessionId, step } },
        data: { status: 'failed', attempts, lastError: message.slice(0, 500) },
      });

      steps[step] = 'failed';

      // Out of attempts: give up on this run and raise the alarm. Otherwise
      // stay `deleting` so the sweeper picks it up after a growing wait.
      const exhausted = attempts >= MAX_ATTEMPTS;
      await db.session.update({
        where: { id: sessionId },
        data: { status: exhausted ? 'deletion_failed' : 'deleting' },
      });

      logger.error('deletion.step_failed', {
        session_id: sessionId,
        step,
        attempts,
        exhausted,
        error: message,
      });

      return {
        sessionId,
        status: 'deletion_failed',
        steps,
        failedStep: step,
        error: message,
      };
    }
  }

  await finish(db, session, steps);

  logger.info('deletion.completed', { session_id: sessionId, end_reason: session.endReason });

  return { sessionId, status: 'deleted', steps };
}

async function ensureStepRows(db: PrismaClient, sessionId: string): Promise<void> {
  await db.deletionStep.createMany({
    data: DELETION_STEPS.map((step) => ({ sessionId, step })),
    skipDuplicates: true,
  });
}

async function runStep(
  step: DeletionStepName,
  session: Session,
  adapters: DeletionAdapters,
): Promise<StepOutcome> {
  const db = getDb();
  const sessionId = session.id;

  switch (step) {
    case 'freeze': {
      // The session is already out of service; confirm it rather than assume.
      const current = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
      if (current.status === 'active') {
        throw new Error('Session went back to active; refusing to delete');
      }
      return 'done';
    }

    case 'revoke_notion': {
      // Revoking first means nothing can be written to the workspace while the
      // rest of the deletion runs.
      if (!session.notionTokenEnc) return 'skipped';
      await adapters.revokeNotionToken(session);
      return 'done';
    }

    case 'notion_pages': {
      const refs = await refsFor(sessionId, ['notion_page', 'notion_database']);
      if (refs.length === 0) return 'skipped';

      // Pages in the visitor's own workspace belong to the visitor. The delete
      // screen asks; without a yes they stay, and the register rows for them
      // are dropped by the `register` step.
      if (!session.deleteNotionPages) return 'skipped';

      for (const { kind, ref } of refs) {
        await adapters.deleteNotionPage(session, ref);
        await clearResource(sessionId, kind, ref);
      }
      return 'done';
    }

    case 'keys': {
      if (!session.geminiKeyEnc && !session.notionTokenEnc && !session.supabaseKeyEnc) {
        return 'skipped';
      }
      await db.session.update({
        where: { id: sessionId },
        data: { geminiKeyEnc: null, notionTokenEnc: null, supabaseKeyEnc: null },
      });
      return 'done';
    }

    case 'cognee': {
      const refs = await refsFor(sessionId, ['cognee_dataset']);
      if (refs.length === 0) return 'skipped';

      let removed = 0;
      for (const { kind, ref } of refs) {
        const result = await adapters.deleteCogneeDataset(ref);
        if (result === 'deleted') removed += 1;
        await clearResource(sessionId, kind, ref);
      }

      // Every dataset was already absent — a read, so honestly `skipped`.
      return removed === 0 ? 'skipped' : 'done';
    }

    case 'uploads': {
      const refs = await refsFor(sessionId, ['upload']);
      if (refs.length === 0) return 'skipped';

      for (const { kind, ref } of refs) {
        await adapters.deleteUpload(session, ref);
        await clearResource(sessionId, kind, ref);
      }
      return 'done';
    }

    case 'checkpoints': {
      const refs = await refsFor(sessionId, ['checkpoint_thread']);
      if (refs.length === 0) return 'skipped';

      for (const { kind, ref } of refs) {
        await adapters.deleteCheckpointThread(ref);
        await clearResource(sessionId, kind, ref);
      }
      return 'done';
    }

    case 'langfuse': {
      // Traces are found by session ID, not from the register, because the
      // tracing SDK creates them without us registering each one.
      const deleted = await adapters.deleteLangfuseTraces(sessionId);
      await clearKind(sessionId, 'langfuse_session');
      return deleted === 0 ? 'skipped' : 'done';
    }

    case 'register': {
      // Last: until here the register is what tells the job what to remove.
      const { count } = await db.sessionResource.deleteMany({ where: { sessionId } });
      return count === 0 ? 'skipped' : 'done';
    }
  }
}

async function refsFor(sessionId: string, kinds: ResourceKind[]) {
  return getDb().sessionResource.findMany({
    where: { sessionId, kind: { in: kinds } },
    select: { kind: true, ref: true },
    orderBy: { id: 'asc' },
  });
}

/**
 * Drops a resource's row the moment it is gone, so a retry does not try to
 * remove it again and a crash mid-step cannot lose track of what was done.
 */
async function clearResource(sessionId: string, kind: ResourceKind, ref: string): Promise<void> {
  await getDb().sessionResource.deleteMany({ where: { sessionId, kind, ref } });
}

async function clearKind(sessionId: string, kind: ResourceKind): Promise<void> {
  await getDb().sessionResource.deleteMany({ where: { sessionId, kind } });
}

/**
 * Writes the receipt, then deletes the session row. The cascade takes the
 * resources and step rows with it, so what remains is proof without personal
 * data: a hash, two timestamps, the reason, and the steps.
 *
 * Both happen in one transaction — a receipt without a deleted session, or a
 * deleted session without a receipt, would each be a lie of a different kind.
 */
async function finish(
  db: PrismaClient,
  session: Session,
  steps: RunResult['steps'],
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.deletionReceipt.upsert({
      where: { sessionHash: sessionHash(session.id) },
      create: {
        sessionHash: sessionHash(session.id),
        createdAt: session.createdAt,
        deletedAt: new Date(),
        endReason: session.endReason ?? 'expired',
        steps,
      },
      update: {},
    });

    await tx.session.delete({ where: { id: session.id } });
  });
}

/** Whether a stalled session is due for another attempt. */
export function isRetryDue(
  session: Pick<Session, 'status'>,
  lastActivityAt: Date,
  attempts: number,
  now = new Date(),
): boolean {
  if (session.status !== 'deleting' && session.status !== 'deletion_failed') return false;
  return now.getTime() - lastActivityAt.getTime() >= retryDueAfterMs(attempts);
}
