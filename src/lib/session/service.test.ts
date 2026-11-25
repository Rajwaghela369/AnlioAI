import 'dotenv/config';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { getDb, disconnectDb } from '@/lib/db/client';
import {
  SessionUnavailableError,
  createSession,
  getCredential,
  findExpiredSessions,
  listResources,
  registerResource,
  requestDeletion,
  requireUsableSession,
  sessionHash,
} from './service';

/**
 * These run against the real Neon database — the point is that rows survive a
 * round trip through Postgres, which a mock cannot show. Every session created
 * here is deleted afterwards, and the cascade takes its resources with it.
 */

const created: string[] = [];

async function session(input: Partial<Parameters<typeof createSession>[0]> = {}) {
  const s = await createSession({
    dataSource: 'notion',
    geminiKey: 'AIzaTestKeyNotReal000000000000000000',
    ...input,
  });
  created.push(s.id);
  return s;
}

afterEach(async () => {
  if (created.length === 0) return;
  await getDb().session.deleteMany({ where: { id: { in: created.splice(0) } } });
});

afterAll(async () => {
  await disconnectDb();
});

describe('session lifecycle', () => {
  it('creates an active session expiring in seven days', async () => {
    const s = await session();

    expect(s.status).toBe('active');
    expect(s.endReason).toBeNull();

    const days = (s.expiresAt.getTime() - s.createdAt.getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 3);
  });

  it('round-trips credentials through the database', async () => {
    const s = await session({
      geminiKey: 'AIzaGemini000000000000000000000000000',
      notionToken: 'ntn_notion0000000000000000000000000',
    });

    expect(await getCredential(s.id, 'gemini_key')).toBe('AIzaGemini000000000000000000000000000');
    expect(await getCredential(s.id, 'notion_token')).toBe('ntn_notion0000000000000000000000000');
    // Not supplied, so absent rather than empty.
    expect(await getCredential(s.id, 'supabase_key')).toBeNull();
  });

  it('stores credentials as ciphertext, not plaintext', async () => {
    const s = await session({ geminiKey: 'AIzaPlainVisible00000000000000000000' });

    const row = await getDb().session.findUniqueOrThrow({ where: { id: s.id } });
    const raw = Buffer.from(row.geminiKeyEnc!).toString('utf8');

    expect(raw).not.toContain('AIzaPlainVisible');
  });

  it('refuses an unknown session', async () => {
    await expect(
      requireUsableSession('00000000-0000-4000-8000-000000000000'),
    ).rejects.toMatchObject({ reason: 'not_found' });
  });

  it('refuses a session once deletion is requested', async () => {
    const s = await session();
    await requestDeletion(s.id, 'user_request');

    await expect(requireUsableSession(s.id)).rejects.toBeInstanceOf(SessionUnavailableError);
    await expect(requireUsableSession(s.id)).rejects.toMatchObject({ reason: 'deleting' });
    // And the credentials are no longer reachable through the service.
    await expect(getCredential(s.id, 'gemini_key')).rejects.toMatchObject({ reason: 'deleting' });
  });

  it('refuses an active session that is past its expiry', async () => {
    const s = await session();
    await getDb().session.update({
      where: { id: s.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(requireUsableSession(s.id)).rejects.toMatchObject({ reason: 'expired' });
  });

  it('treats a repeated deletion request as the same request', async () => {
    const s = await session();

    const first = await requestDeletion(s.id, 'user_request');
    const second = await requestDeletion(s.id, 'expired');

    expect(first.endReason).toBe('user_request');
    // The original reason stands; the second call does not overwrite it.
    expect(second.endReason).toBe('user_request');
    expect(second.status).toBe('deleting');
  });
});

describe('resource register', () => {
  it('records resources and keeps registration idempotent', async () => {
    const s = await session();

    await registerResource(s.id, 'cognee_dataset', `session_${s.id}`);
    await registerResource(s.id, 'notion_page', 'page-abc');
    await registerResource(s.id, 'cognee_dataset', `session_${s.id}`);

    const rows = await listResources(s.id);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.kind).sort()).toEqual(['cognee_dataset', 'notion_page']);
  });

  it('removes resources with the session', async () => {
    const s = await session();
    await registerResource(s.id, 'upload', 'uploads/photo.jpg');

    await getDb().session.delete({ where: { id: s.id } });
    created.splice(created.indexOf(s.id), 1);

    expect(await listResources(s.id)).toHaveLength(0);
  });
});

describe('sweeper support', () => {
  it('finds expired active sessions and ignores ones already being deleted', async () => {
    const past = new Date(Date.now() - 60_000);

    const expired = await session();
    await getDb().session.update({ where: { id: expired.id }, data: { expiresAt: past } });

    const alreadyDeleting = await session();
    await getDb().session.update({
      where: { id: alreadyDeleting.id },
      data: { expiresAt: past, status: 'deleting' },
    });

    const fresh = await session();

    const found = (await findExpiredSessions(100)).map((s) => s.id);
    expect(found).toContain(expired.id);
    expect(found).not.toContain(alreadyDeleting.id);
    expect(found).not.toContain(fresh.id);
  });
});

describe('receipt key', () => {
  it('hashes the session ID, stably and without revealing it', () => {
    const id = '8f1c2b3a-0000-4000-8000-000000000000';
    const hash = sessionHash(id);

    expect(hash).toHaveLength(64);
    expect(hash).not.toContain(id);
    expect(sessionHash(id)).toBe(hash);
  });
});
