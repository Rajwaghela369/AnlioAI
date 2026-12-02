import { clientForToken, notionCall } from './client';
import { getEnv } from '@/lib/config/env';
import { logger } from '@/lib/logging/logger';

/** Revokes a client's OAuth token, so nothing can be written to their Notion again. */
export async function revokeNotionToken(token: string): Promise<void> {
  const { NOTION_OAUTH_CLIENT_ID: clientId, NOTION_OAUTH_CLIENT_SECRET: clientSecret } = getEnv();

  if (!clientId || !clientSecret) {
    throw new Error('NOTION_OAUTH_CLIENT_ID / _SECRET not set; cannot revoke the stored token');
  }

  const res = await fetch('https://api.notion.com/v1/oauth/revoke', {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(30_000),
  });

  if (res.ok) {
    logger.info('notion.token_revoked');
    return;
  }

  // invalid_grant means the token is already dead, which is what we want.
  const body = await res.text().catch(() => '');
  if (res.status === 400 && body.includes('invalid_grant')) return;
  throw new Error(`Notion token revocation failed: ${res.status}`);
}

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
    const page = await notionCall('pages.retrieve', () => notion.pages.retrieve({ page_id: pageId }));
    const p = page as { archived?: boolean; in_trash?: boolean };
    return { archived: Boolean(p.archived ?? p.in_trash) };
  } catch (error) {
    const e = error as { code?: string; status?: number };
    if (e.code === 'object_not_found' || e.status === 404) return 'gone';
    throw error;
  }
}
