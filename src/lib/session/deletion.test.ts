import 'dotenv/config';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disconnectDb, getDb } from '@/lib/db/client';
import {
  CLAIM_LEASE_MS,
  DELETION_STEPS,
  MAX_ATTEMPTS,
  type DeletionAdapters,
  defaultAdapters,
  retryDelayMs,
  retryDueAfterMs,
  runDeletion,
} from './deletion';
import { createSession, registerResource, requestDeletion, sessionHash } from './service';
import { claimSessions, sweep } from './sweeper';

/**
 * Against real Neon. These tests are the Phase 1 exit check the plan left to
 * Phase 6 — a session with registered resources deletes to a receipt with
 * nothing left behind — plus the failure behaviour, which is where a deletion
 * job is actually worth testing.
 *
 * The outside services are stubbed: what is under test is the job's bookkeeping
 * (order, resumption, idempotence, honesty about skipping), not Cognee's or
 * Langfuse's own deletion. Those are verified against the real APIs separately.
 */

const created: string[] = [];
const hashes: string[] = [];

async function newSession(input: Partial<Parameters<typeof createSession>[0]> = {}) {
  const s = await createSession({
    dataSource: 'notion',
    geminiKey: 'AIzaTestKeyNotReal000000000000000000',
    notionToken: 'ntn_testTokenNotReal0000000000000000',
    ...input,
  });
  created.push(s.id);
  hashes.push(sessionHash(s.id));
  return s;
}

function stubAdapters(overrides: Partial<DeletionAdapters> = {}): DeletionAdapters {
  return {
    revokeNotionToken: vi.fn(async () => {}),
    deleteNotionPage: vi.fn(async () => {}),
    deleteUpload: vi.fn(async () => {}),
    deleteCogneeDataset: vi.fn(async () => 'deleted' as const),
    deleteCheckpointThread: vi.fn(async () => {}),
    deleteLangfuseTraces: vi.fn(async () => 2),
    ...overrides,
  };
}

beforeEach(() => {
  created.length = 0;
  hashes.length = 0;
});

afterEach(async () => {
  const db = getDb();
  if (created.length) await db.session.deleteMany({ where: { id: { in: created } } });
  if (hashes.length) await db.deletionReceipt.deleteMany({ where: { sessionHash: { in: hashes } } });
});

afterAll(async () => {
  await disconnectDb();
});

describe('deletion job', () => {
  it('deletes a session with every resource kind and leaves a receipt', async () => {
    const s = await newSession({ deleteNotionPages: true });
    const db = getDb();

    await registerResource(s.id, 'notion_page', 'page-1');
    await registerResource(s.id, 'notion_database', 'db-1');
    await registerResource(s.id, 'cognee_dataset', `session_${s.id}`);
    await registerResource(s.id, 'upload', 'uploads/photo.jpg');
    await registerResource(s.id, 'checkpoint_thread', `thread_${s.id}`);
    await registerResource(s.id, 'langfuse_session', s.id);

    await requestDeletion(s.id, 'user_request');
    const result = await runDeletion(s.id, stubAdapters());

    expect(result.status).toBe('deleted');
    // Every step ran; none was left pending.
    expect(Object.keys(result.steps).sort()).toEqual([...DELETION_STEPS].sort());
    expect(Object.values(result.steps)).not.toContain('failed');

    // Nothing left behind: no session, no resources, no step rows.
    expect(await db.session.findUnique({ where: { id: s.id } })).toBeNull();
    expect(await db.sessionResource.count({ where: { sessionId: s.id } })).toBe(0);
    expect(await db.deletionStep.count({ where: { sessionId: s.id } })).toBe(0);

    const receipt = await db.deletionReceipt.findUnique({
      where: { sessionHash: sessionHash(s.id) },
    });
    expect(receipt).not.toBeNull();
    expect(receipt!.endReason).toBe('user_request');
    expect(receipt!.sessionHash).not.toContain(s.id);
  });

  it('calls each adapter with what was registered', async () => {
    const s = await newSession({ deleteNotionPages: true });
    const adapters = stubAdapters();

    await registerResource(s.id, 'notion_page', 'page-xyz');
    await registerResource(s.id, 'cognee_dataset', 'ds-xyz');
    await registerResource(s.id, 'upload', 'uploads/a.png');

    await requestDeletion(s.id, 'user_request');
    await runDeletion(s.id, adapters);

    expect(adapters.revokeNotionToken).toHaveBeenCalledOnce();
    expect(adapters.deleteNotionPage).toHaveBeenCalledWith(expect.anything(), 'page-xyz');
    expect(adapters.deleteCogneeDataset).toHaveBeenCalledWith('ds-xyz');
    expect(adapters.deleteUpload).toHaveBeenCalledWith(expect.anything(), 'uploads/a.png');
    expect(adapters.deleteLangfuseTraces).toHaveBeenCalledWith(s.id);
  });

  it('skips steps with nothing registered rather than inventing work', async () => {
    const s = await newSession({ notionToken: undefined });
    const adapters = stubAdapters({ deleteLangfuseTraces: vi.fn(async () => 0) });

    await requestDeletion(s.id, 'user_request');
    const result = await runDeletion(s.id, adapters);

    expect(result.status).toBe('deleted');
    expect(result.steps.revoke_notion).toBe('skipped');
    expect(result.steps.notion_pages).toBe('skipped');
    expect(result.steps.cognee).toBe('skipped');
    expect(result.steps.uploads).toBe('skipped');
    expect(result.steps.langfuse).toBe('skipped');
    // A Gemini key was stored, so clearing it is real work.
    expect(result.steps.keys).toBe('done');
    expect(adapters.deleteNotionPage).not.toHaveBeenCalled();
  });

  it('keeps the visitor’s Notion pages when they did not ask for them to go', async () => {
    const s = await newSession({ deleteNotionPages: false });
    const adapters = stubAdapters();
    await registerResource(s.id, 'notion_page', 'page-keep');

    await requestDeletion(s.id, 'user_request');
    const result = await runDeletion(s.id, adapters);

    expect(result.steps.notion_pages).toBe('skipped');
    expect(adapters.deleteNotionPage).not.toHaveBeenCalled();
    // The page stays, but our register row does not.
    expect(await getDb().sessionResource.count({ where: { sessionId: s.id } })).toBe(0);
  });

  it('refuses to run while the session is still active', async () => {
    const s = await newSession();
    await expect(runDeletion(s.id, stubAdapters())).rejects.toThrow(/still active/);
  });

  it('treats an already-deleted session as done', async () => {
    const result = await runDeletion('00000000-0000-4000-8000-000000000000', stubAdapters());
    expect(result.status).toBe('deleted');
  });
});

describe('failure and resumption', () => {
  it('stops at the failing step, records the error, and leaves the rest pending', async () => {
    const s = await newSession();
    await registerResource(s.id, 'cognee_dataset', 'ds-boom');
    await registerResource(s.id, 'upload', 'uploads/later.png');

    const adapters = stubAdapters({
      deleteCogneeDataset: vi.fn(async () => {
        throw new Error('Cognee 503 on /api/v1/datasets');
      }),
    });

    await requestDeletion(s.id, 'user_request');
    const result = await runDeletion(s.id, adapters);

    expect(result.status).toBe('deletion_failed');
    expect(result.failedStep).toBe('cognee');
    expect(result.error).toMatch(/503/);

    const db = getDb();
    // The session survives, so a later run can finish the job.
    const session = await db.session.findUniqueOrThrow({ where: { id: s.id } });
    expect(session.status).toBe('deleting');

    const steps = await db.deletionStep.findMany({ where: { sessionId: s.id } });
    const byName = Object.fromEntries(steps.map((r) => [r.step, r]));

    expect(byName.cognee.status).toBe('failed');
    expect(byName.cognee.attempts).toBe(1);
    expect(byName.cognee.lastError).toMatch(/503/);
    // Steps after the failure were not attempted.
    expect(byName.uploads.status).toBe('pending');
    expect(byName.register.status).toBe('pending');
    // The upload is untouched, so the retry still knows to remove it.
    expect(await db.sessionResource.count({ where: { sessionId: s.id, kind: 'upload' } })).toBe(1);
    // And no receipt was written for a deletion that did not happen.
    expect(
      await db.deletionReceipt.findUnique({ where: { sessionHash: sessionHash(s.id) } }),
    ).toBeNull();
  });

  it('resumes without redoing finished steps', async () => {
    const s = await newSession();
    await registerResource(s.id, 'cognee_dataset', 'ds-retry');
    await requestDeletion(s.id, 'user_request');

    let calls = 0;
    const failing = stubAdapters({
      deleteCogneeDataset: vi.fn(async () => {
        calls += 1;
        throw new Error('transient');
      }),
    });

    await runDeletion(s.id, failing);
    expect(calls).toBe(1);

    const revokeOnRetry = vi.fn(async () => {});
    const working = stubAdapters({ revokeNotionToken: revokeOnRetry });
    const second = await runDeletion(s.id, working);

    expect(second.status).toBe('deleted');
    // revoke_notion already succeeded on the first run, so it is not repeated.
    expect(revokeOnRetry).not.toHaveBeenCalled();
    expect(second.steps.revoke_notion).toBe('done');
    expect(second.steps.cognee).toBe('done');
  });

  it('gives up as deletion_failed once attempts run out', async () => {
    const s = await newSession();
    await registerResource(s.id, 'cognee_dataset', 'ds-hopeless');
    await requestDeletion(s.id, 'user_request');

    const adapters = stubAdapters({
      deleteCogneeDataset: vi.fn(async () => {
        throw new Error('still broken');
      }),
    });

    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      await runDeletion(s.id, adapters);
    }

    const session = await getDb().session.findUniqueOrThrow({ where: { id: s.id } });
    expect(session.status).toBe('deletion_failed');

    const step = await getDb().deletionStep.findUniqueOrThrow({
      where: { sessionId_step: { sessionId: s.id, step: 'cognee' } },
    });
    expect(step.attempts).toBe(MAX_ATTEMPTS);
  });

  it('grows the wait between attempts', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(4 * 60_000);
    expect(retryDelayMs(3)).toBe(9 * 60_000);
    // Capped, so a stuck session is retried regularly rather than never.
    expect(retryDelayMs(10)).toBe(30 * 60_000);
  });

  it('never allows a re-claim sooner than the claim lease', () => {
    // A session claimed but not yet attempted must be left alone for the
    // lease; otherwise a second sweeper takes a session already in hand.
    expect(retryDueAfterMs(0)).toBe(CLAIM_LEASE_MS);
    expect(retryDueAfterMs(1)).toBe(CLAIM_LEASE_MS);
    expect(retryDueAfterMs(3)).toBe(9 * 60_000);
  });
});

describe('refusing to skip what it cannot remove', () => {
  it('fails loudly when a stored Notion token cannot be revoked', async () => {
    // The session holds an OAuth-shaped token but no OAuth credentials exist
    // to revoke it with (they arrive in Phase 5). Passing the step would leave
    // a live token behind under a receipt claiming erasure.
    const s = await newSession();
    await requestDeletion(s.id, 'user_request');

    const result = await runDeletion(s.id, defaultAdapters);

    expect(result.status).toBe('deletion_failed');
    expect(result.failedStep).toBe('revoke_notion');
    expect(result.error).toMatch(/cannot be revoked/);
  });

  it('fails loudly on a resource kind with no adapter at all', async () => {
    const s = await newSession({ notionToken: undefined });
    await registerResource(s.id, 'upload', 'uploads/orphan.png');
    await requestDeletion(s.id, 'user_request');

    const result = await runDeletion(s.id, {
      ...defaultAdapters,
      deleteCogneeDataset: vi.fn(async () => 'absent' as const),
      deleteLangfuseTraces: vi.fn(async () => 0),
    });

    expect(result.status).toBe('deletion_failed');
    expect(result.failedStep).toBe('uploads');
    expect(result.error).toMatch(/no adapter is wired yet/);
  });

  it('skips those steps when the session created nothing of that kind', async () => {
    const s = await newSession({ notionToken: undefined });
    await requestDeletion(s.id, 'user_request');

    // Only Cognee and Langfuse adapters are real here, and both have nothing
    // to do, so the unwired ones are never reached.
    const result = await runDeletion(s.id, {
      ...defaultAdapters,
      deleteCogneeDataset: vi.fn(async () => 'absent' as const),
      deleteLangfuseTraces: vi.fn(async () => 0),
    });

    expect(result.status).toBe('deleted');
  });
});

describe('sweeper', () => {
  it('claims an expired session, deletes it, and writes the receipt', async () => {
    const s = await newSession({ notionToken: undefined });
    await registerResource(s.id, 'cognee_dataset', 'ds-expired');

    await getDb().session.update({
      where: { id: s.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const result = await sweep({
      limit: 50,
      adapters: stubAdapters({ deleteLangfuseTraces: vi.fn(async () => 0) }),
    });

    expect(result.sessionIds).toContain(s.id);
    expect(await getDb().session.findUnique({ where: { id: s.id } })).toBeNull();

    const receipt = await getDb().deletionReceipt.findUniqueOrThrow({
      where: { sessionHash: sessionHash(s.id) },
    });
    // Nobody asked — the clock did.
    expect(receipt.endReason).toBe('expired');
  });

  it('leaves sessions that have not expired alone', async () => {
    const s = await newSession();
    const claimed = await claimSessions(50);
    expect(claimed).not.toContain(s.id);
  });

  it('does not hand the same session to two concurrent sweeps', async () => {
    const s = await newSession();
    await getDb().session.update({
      where: { id: s.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    // Two guards, either of which is enough: `for update skip locked` makes a
    // concurrent claim step over the locked row, and the claim lease keeps a
    // just-claimed session out of the next sweep. The session is handed out
    // exactly once.
    const [a, b] = await Promise.all([claimSessions(50), claimSessions(50)]);
    const concurrent = [a, b].filter((ids) => ids.includes(s.id)).length;
    expect(concurrent).toBe(1);

    // And a sweep straight afterwards does not take it again.
    const next = await claimSessions(50);
    expect(next).not.toContain(s.id);
  });
});
