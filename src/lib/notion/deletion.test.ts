import 'dotenv/config';
import { afterEach, describe, expect, it } from 'vitest';
import { clientForToken, notionCall } from './client';
import { deleteNotionPage } from './deletion';

// Live: creates throwaway pages under NOTION_DEMO_PARENT_PAGE_ID and archives them.
const token = process.env.NOTION_TOKEN;
const parentPageId = process.env.NOTION_DEMO_PARENT_PAGE_ID;
const describeLive = token && parentPageId ? describe : describe.skip;

const pages: string[] = [];

async function createTestPage(label: string): Promise<string> {
  const page = await notionCall('test.pages.create', () =>
    clientForToken(token!).pages.create({
      parent: { type: 'page_id', page_id: parentPageId! },
      properties: { title: { title: [{ type: 'text', text: { content: label } }] } },
    }),
  );
  pages.push(page.id);
  return page.id;
}

async function isArchived(pageId: string): Promise<boolean> {
  const page = await clientForToken(token!).pages.retrieve({ page_id: pageId });
  const p = page as { archived?: boolean; in_trash?: boolean };
  return Boolean(p.archived ?? p.in_trash);
}

afterEach(async () => {
  for (const pageId of pages.splice(0)) {
    await clientForToken(token!)
      .pages.update({ page_id: pageId, archived: true })
      .catch(() => {});
  }
});

describeLive('Notion page deletion', () => {
  it('archives a page and confirms it, and is safe to repeat', async () => {
    const pageId = await createTestPage(`TEST-DELETE-${Date.now()}`);
    expect(await isArchived(pageId)).toBe(false);

    await deleteNotionPage(token!, pageId);
    await deleteNotionPage(token!, pageId);

    expect(await isArchived(pageId)).toBe(true);
  });

  it('treats a missing page as already gone', async () => {
    await expect(
      deleteNotionPage(token!, '00000000-0000-4000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });
});
