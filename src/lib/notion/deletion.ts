import { clientForToken, notionCall } from './client';

/**
 * Archives a page (Notion's API has no hard delete; trash empties after 30 days).
 * Reads first, because archiving an archived page errors on retry.
 */
export async function deleteNotionPage(token: string, pageId: string): Promise<void> {
  const notion = clientForToken(token);

  const current = await retrievePage(notion, pageId);
  if (current === 'gone' || current.archived) return;

  await notionCall('pages.update.archive', () =>
    notion.pages.update({ page_id: pageId, archived: true }),
  );

  const after = await retrievePage(notion, pageId);
  if (after !== 'gone' && !after.archived) {
    throw new Error(`Notion page ${pageId} is still not archived after the update`);
  }
}

async function retrievePage(
  notion: ReturnType<typeof clientForToken>,
  pageId: string,
): Promise<'gone' | { archived: boolean }> {
  try {
    const page = await notionCall('pages.retrieve', () =>
      notion.pages.retrieve({ page_id: pageId }),
    );
    const p = page as { archived?: boolean; in_trash?: boolean };
    return { archived: Boolean(p.archived ?? p.in_trash) };
  } catch (error) {
    const e = error as { code?: string; status?: number };
    if (e.code === 'object_not_found' || e.status === 404) return 'gone';
    throw error;
  }
}
