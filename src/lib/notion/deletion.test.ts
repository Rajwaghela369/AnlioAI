import 'dotenv/config';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { clientForToken, notionCall } from './client';
import { deleteNotionPage } from './deletion';
import { NORDHAUS } from './nordhaus';
import { disconnectDb, getDb } from '@/lib/db/client';
import { createSession, registerResource } from '@/lib/session/service';
import type { Session } from '@/generated/prisma/client';

/**
 * Against the real NordHaus workspace.
 *
 * The deletion job's promise is that a registered page is actually gone, so
 * this exercises the real page archive and the read-back that confirms it. The
 * pages are created here and removed in the same test, in the Tickets database,
 * marked clearly as test rows.
 */

const token = process.env.NOTION_TOKEN;
const describeLive = token ? describe : describe.skip;

const pages: string[] = [];
const sessions: string[] = [];

async function testSession(): Promise<Session> {
  const s = await createSession({
    dataSource: 'notion',
    geminiKey: 'AIzaTestKeyNotReal000000000000000000',
    // No Notion token: in Notion mode the pages belong to our own workspace
    // and were created with the platform token.
  });
  sessions.push(s.id);
  return s;
}

/** A throwaway ticket row to archive. */
async function createTestPage(label: string): Promise<string> {
  const spec = NORDHAUS.tickets;
  const notion = clientForToken(token!);

  const page = await notionCall('test.pages.create', () =>
    notion.pages.create({
      parent: { type: 'data_source_id', data_source_id: spec.dataSourceId },
      properties: {
        [spec.title]: { title: [{ type: 'text', text: { content: label } }] },
        [spec.props.summary]: {
          rich_text: [{ type: 'text', text: { content: 'Created by an automated test.' } }],
        },
      },
    }),
  );

  pages.push(page.id);
  return page.id;
}

async function isArchived(pageId: string): Promise<boolean> {
  const notion = clientForToken(token!);
  const page = await notionCall('test.pages.retrieve', () =>
    notion.pages.retrieve({ page_id: pageId }),
  );
  const p = page as { archived?: boolean; in_trash?: boolean };
  return Boolean(p.archived ?? p.in_trash);
}

afterEach(async () => {
  // Archive anything a failing test left behind, so the workspace stays clean.
  for (const pageId of pages.splice(0)) {
    try {
      const notion = clientForToken(token!);
      await notionCall('test.cleanup', () =>
        notion.pages.update({ page_id: pageId, archived: true }),
      );
    } catch {
      /* already gone */
    }
  }

  if (sessions.length) {
    await getDb().session.deleteMany({ where: { id: { in: sessions.splice(0) } } });
  }
});

afterAll(async () => {
  await disconnectDb();
});

describeLive('Notion page deletion', () => {
  it('archives a page and confirms it by reading it back', async () => {
    const session = await testSession();
    const pageId = await createTestPage(`TEST-DELETE-${Date.now()}`);
    await registerResource(session.id, 'notion_page', pageId);

    expect(await isArchived(pageId)).toBe(false);

    await deleteNotionPage(session, pageId);

    expect(await isArchived(pageId)).toBe(true);
  });

  it('is safe to repeat, as a retry will', async () => {
    const session = await testSession();
    const pageId = await createTestPage(`TEST-DELETE-TWICE-${Date.now()}`);

    await deleteNotionPage(session, pageId);
    await deleteNotionPage(session, pageId);

    expect(await isArchived(pageId)).toBe(true);
  });

  it('treats a page that no longer exists as already gone', async () => {
    const session = await testSession();
    // A well-formed ID that refers to nothing.
    await expect(
      deleteNotionPage(session, '00000000-0000-4000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });

  it('fails rather than passing when no token is available', async () => {
    const session = await testSession();
    const saved = process.env.NOTION_TOKEN;
    delete process.env.NOTION_TOKEN;

    try {
      await expect(deleteNotionPage(session, 'any-page')).rejects.toThrow(/no Notion token/i);
    } finally {
      process.env.NOTION_TOKEN = saved;
    }
  });
});
