import { clientForToken, notionCall } from './client';
import { decryptSecret, secretAad } from '@/lib/crypto/secrets';
import { logger } from '@/lib/logging/logger';
import type { Session } from '@/generated/prisma/client';

/**
 * The Notion half of the deletion job.
 *
 * Until now these two steps threw by default, because leaving a visitor's data
 * behind under a receipt claiming erasure is worse than a visible failure.
 * They can be wired because the token is now real.
 *
 * Notion has no hard delete through the API. `archived: true` moves a page to
 * the workspace trash, where Notion removes it after 30 days — so for pages we
 * created in *our own* workspace that is the strongest available action, and
 * the step says so rather than implying the bytes are gone.
 */

/**
 * Revokes the session's Notion access.
 *
 * For an OAuth token (Phase 5, a client business connecting its own workspace)
 * this calls Notion's revocation endpoint, after which the token cannot be used
 * again — the point being that nothing can be written to the visitor's
 * workspace while the rest of the deletion runs.
 *
 * An internal integration token is not revocable and is ours, not the
 * visitor's: it is shared by every session in Notion mode, so revoking it would
 * break the demo for everyone. Those sessions store no token at all, which is
 * why the step skips on an empty column before reaching this function.
 */
export async function revokeNotionToken(session: Session): Promise<void> {
  if (!session.notionTokenEnc) {
    throw new Error('revokeNotionToken called for a session with no stored Notion token');
  }

  const token = decryptSecret(
    Buffer.from(session.notionTokenEnc),
    secretAad(session.id, 'notion_token'),
  );

  const clientId = process.env.NOTION_OAUTH_CLIENT_ID;
  const clientSecret = process.env.NOTION_OAUTH_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    // A stored token with no way to revoke it must not pass as done. Phase 5
    // adds the OAuth credentials; until then no session should hold a token.
    throw new Error(
      'A Notion token is stored for this session but NOTION_OAUTH_CLIENT_ID / ' +
        'NOTION_OAUTH_CLIENT_SECRET are not set, so it cannot be revoked. ' +
        'Refusing to mark the step done while the token stays valid.',
    );
  }

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const res = await fetch('https://api.notion.com/v1/oauth/revoke', {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(30_000),
  });

  // 400 with invalid_grant means the token is already dead, which is the state
  // this step wants. Anything else is a failure.
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 400 && body.includes('invalid_grant')) {
      logger.info('notion.token_already_revoked', { session_id: session.id });
      return;
    }
    throw new Error(`Notion token revocation failed: ${res.status}`);
  }

  logger.info('notion.token_revoked', { session_id: session.id });
}

/**
 * Moves a page the session created to the workspace trash.
 *
 * The page's state is read first, because Notion refuses to archive a page that
 * is already archived — it answers "Can't edit block that is archived", not a
 * 404. A retry or a resumed run will always repeat this step, so without the
 * read the second attempt fails on a page that is already in the state we want.
 *
 * Absence and already-archived are therefore both decided by a read. A 404
 * means the page is gone; anything else propagates.
 */
export async function deleteNotionPage(session: Session, pageId: string): Promise<void> {
  const notion = clientForToken(tokenFor(session));

  const current = await retrievePage(notion, pageId);

  if (current === 'gone') {
    logger.info('notion.page_already_gone', { session_id: session.id });
    return;
  }

  if (current.archived) {
    logger.info('notion.page_already_archived', { session_id: session.id });
    return;
  }

  await notionCall('pages.update.archive', () =>
    notion.pages.update({ page_id: pageId, archived: true }),
  );

  // Confirm, rather than trusting the call to have meant what it said.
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
    if (isNotFound(error)) return 'gone';
    throw error;
  }
}

/**
 * The token to act with: the session's own when it has one, otherwise our
 * platform token, because in Notion mode the pages were created with it.
 */
function tokenFor(session: Session): string {
  if (session.notionTokenEnc) {
    return decryptSecret(
      Buffer.from(session.notionTokenEnc),
      secretAad(session.id, 'notion_token'),
    );
  }

  const platform = process.env.NOTION_TOKEN;
  if (!platform) {
    throw new Error(
      'No Notion token available for this session and NOTION_TOKEN is not set, ' +
        'so the page cannot be removed.',
    );
  }
  return platform;
}

function isNotFound(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  const status = (error as { status?: number }).status;
  return code === 'object_not_found' || status === 404;
}
