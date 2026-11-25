import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { MAX_ATTEMPTS, retryDueAfterMs, runDeletion, type DeletionAdapters } from './deletion';

/**
 * The hourly sweeper.
 *
 * It picks up what nobody asked about: sessions that quietly expired, and
 * deletions that failed and are due for another attempt. It runs in the Node
 * worker rather than in Postgres — Neon's `pg_cron` can only run SQL, and on
 * Neon it only runs while the compute is awake, which scale-to-zero prevents.
 *
 * Rows are claimed with `select … for update skip locked`, so two sweeper runs
 * never work on the same session. The claim and the status change happen in one
 * transaction; `skip locked` makes a concurrent run step over the locked row
 * instead of waiting for it.
 */

export type SweepResult = {
  claimed: number;
  deleted: number;
  failed: number;
  sessionIds: string[];
};

/**
 * Claims up to `limit` sessions that need the deletion job, and marks them
 * `deleting` in the same transaction as the claim.
 *
 * Three cases qualify:
 * - `active` and past `expires_at` — nobody asked, the clock did
 * - `deleting` whose last activity is older than the backoff — interrupted or
 *   failed mid-run
 * - `deletion_failed` also due — the plan asks for these to be retried too,
 *   because the failure may have been the service, not the data
 *
 * "Last activity" is the later of `claimed_at` and the newest step update, so a
 * session just taken by another sweeper is not due, while one whose worker died
 * becomes due again after the claim lease.
 */
export async function claimSessions(limit = 10): Promise<string[]> {
  const db = getDb();

  // retryDueAfterMs is the single source of the backoff, passed in as an
  // attempt-indexed array rather than restated in SQL.
  const backoff = Array.from({ length: MAX_ATTEMPTS + 1 }, (_, i) => retryDueAfterMs(i) / 1000);

  const rows = await db.$transaction(async (tx) => {
    const claimed = await tx.$queryRaw<Array<{ id: string }>>`
      select s.id
      from sessions s
      left join (
        select session_id,
               max(attempts)   as attempts,
               max(updated_at) as last_attempt_at
        from deletion_steps
        group by session_id
      ) d on d.session_id = s.id
      where (
              s.status = 'active' and s.expires_at <= now()
            )
         or (
              s.status in ('deleting', 'deletion_failed')
              and now() - greatest(
                    coalesce(s.claimed_at, to_timestamp(0)),
                    coalesce(d.last_attempt_at, to_timestamp(0))
                  ) >=
                  make_interval(secs => (${backoff}::double precision[])[least(coalesce(d.attempts, 0), ${MAX_ATTEMPTS}) + 1])
            )
      order by s.expires_at asc
      limit ${limit}
      for update of s skip locked
    `;

    if (claimed.length === 0) return [];

    const ids = claimed.map((r) => r.id);

    // Expired sessions become `deleting` with reason `expired`. Ones already
    // being deleted keep their original reason — the plan's rule.
    const claimedAt = new Date();

    await tx.session.updateMany({
      where: { id: { in: ids }, status: 'active' },
      data: { status: 'deleting', endReason: 'expired', claimedAt },
    });

    // A failed deletion goes back to `deleting` for another run; its original
    // end reason stands.
    await tx.session.updateMany({
      where: { id: { in: ids }, status: { in: ['deleting', 'deletion_failed'] } },
      data: { status: 'deleting', claimedAt },
    });

    return ids;
  });

  return rows;
}

/** One sweep: claim what is due, then run the deletion job for each. */
export async function sweep(
  options: { limit?: number; adapters?: DeletionAdapters } = {},
): Promise<SweepResult> {
  const sessionIds = await claimSessions(options.limit ?? 10);

  const result: SweepResult = { claimed: sessionIds.length, deleted: 0, failed: 0, sessionIds };

  if (sessionIds.length === 0) {
    logger.debug('sweeper.idle');
    return result;
  }

  logger.info('sweeper.claimed', { count: sessionIds.length });

  for (const sessionId of sessionIds) {
    try {
      const run = await runDeletion(sessionId, options.adapters);
      if (run.status === 'deleted') result.deleted += 1;
      else result.failed += 1;
    } catch (error) {
      // The job handles its own step failures; reaching here means something
      // outside the steps broke, and the session stays claimed for the next run.
      result.failed += 1;
      logger.error('sweeper.run_failed', { session_id: sessionId, error: error as Error });
    }
  }

  logger.info('sweeper.finished', {
    claimed: result.claimed,
    deleted: result.deleted,
    failed: result.failed,
  });

  return result;
}
