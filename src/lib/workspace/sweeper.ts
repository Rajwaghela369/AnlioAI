import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { MAX_ATTEMPTS, retryDueAfterMs, runDeletion, type DeletionAdapters } from './deletion';

/** An onboarding untouched this long is abandoned and deleted. */
export const ABANDONED_AFTER_DAYS = 7;

export type SweepResult = { claimed: number; deleted: number; failed: number };

/**
 * Claims abandoned onboardings and stalled deletions, marking them `deleting`
 * in the same transaction. `skip locked` keeps two sweepers off the same rows.
 */
export async function claimWorkspaces(limit = 10): Promise<string[]> {
  const db = getDb();
  const backoff = Array.from({ length: MAX_ATTEMPTS + 1 }, (_, i) => retryDueAfterMs(i) / 1000);

  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      select w.id
      from workspaces w
      left join (
        select workspace_id, max(attempts) as attempts, max(updated_at) as last_attempt_at
        from deletion_steps
        group by workspace_id
      ) d on d.workspace_id = w.id
      where (
              w.status = 'onboarding'
              and w.updated_at <= now() - make_interval(days => ${ABANDONED_AFTER_DAYS})
            )
         or (
              w.status in ('deleting', 'deletion_failed')
              and now() - greatest(
                    coalesce(w.claimed_at, to_timestamp(0)),
                    coalesce(d.last_attempt_at, to_timestamp(0))
                  ) >=
                  make_interval(secs => (${backoff}::double precision[])[least(coalesce(d.attempts, 0), ${MAX_ATTEMPTS}) + 1])
            )
      order by w.updated_at asc
      limit ${limit}
      for update of w skip locked
    `;

    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return [];

    const claimedAt = new Date();
    await tx.workspace.updateMany({
      where: { id: { in: ids }, status: 'onboarding' },
      data: { status: 'deleting', endReason: 'abandoned', claimedAt },
    });
    await tx.workspace.updateMany({
      where: { id: { in: ids }, status: { in: ['deleting', 'deletion_failed'] } },
      data: { status: 'deleting', claimedAt },
    });
    return ids;
  });
}

export async function sweep(
  options: { limit?: number; adapters?: DeletionAdapters } = {},
): Promise<SweepResult> {
  const ids = await claimWorkspaces(options.limit ?? 10);
  const result: SweepResult = { claimed: ids.length, deleted: 0, failed: 0 };

  if (ids.length === 0) {
    logger.debug('sweeper.idle');
    return result;
  }

  for (const workspaceId of ids) {
    try {
      const run = await runDeletion(workspaceId, options.adapters);
      if (run.status === 'deleted') result.deleted += 1;
      else result.failed += 1;
    } catch (error) {
      result.failed += 1;
      logger.error('sweeper.run_failed', { workspace_id: workspaceId, error: error as Error });
    }
  }

  logger.info('sweeper.finished', result);
  return result;
}
