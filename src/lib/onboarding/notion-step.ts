import { isNotionClientError, type Client } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { clientForToken, notionCall } from '@/lib/notion/client';
import { pageIdFromUrl } from '@/lib/notion/connection';
import { setCredential } from '@/lib/workspace/service';
import type { ConnectNotionView, NotionDraft } from './notion-types';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';

type CheckStage = 'key' | 'page' | 'write';

export async function getNotionDraft(workspaceId: string): Promise<NotionDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.notion as NotionDraft | undefined;
  return draft?.pageId ? draft : null;
}

export async function getConnectNotionView(workspaceId: string): Promise<ConnectNotionView> {
  return { draft: await getNotionDraft(workspaceId) };
}

/** Checks the key, that the page is shared with it and that it may write; then stores it encrypted. */
export async function connectNotion(
  workspaceId: string,
  token: string,
  pageUrl: string,
): Promise<NotionDraft> {
  await requireStepReached(workspaceId, 'connect_notion');
  const pageId = pageIdFromUrl(pageUrl);
  const notion = clientForToken(token);

  const me = await check(workspaceId, 'key', () => notion.users.me({}));
  const page = await check(workspaceId, 'page', () => notion.pages.retrieve({ page_id: pageId }));
  await check(workspaceId, 'write', () => proveWrite(notion, pageId));

  await setCredential(workspaceId, 'notion_token', token);
  const draft: NotionDraft = {
    workspaceName: workspaceNameOf(me),
    pageId,
    pageTitle: pageTitleOf(page),
    pageUrl: 'url' in page ? page.url : pageUrl,
    connectedAt: new Date().toISOString(),
  };
  await saveDraft(workspaceId, 'notion', draft);
  logger.info('onboarding.notion_connected', { workspace_id: workspaceId });
  return draft;
}

export async function confirmNotion(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'connect_notion');
  if (!(await getNotionDraft(workspaceId))) throw new HttpError(409, 'Connect your Notion first.');
  if (stepIndex(step) < stepIndex('set_up_back_office')) {
    await goToStep(workspaceId, 'set_up_back_office');
  }
  return { next: '/onboarding/set_up_back_office' };
}

/** Adds a tiny block to the page and removes it again. */
async function proveWrite(notion: Client, pageId: string) {
  const added = await notion.blocks.children.append({
    block_id: pageId,
    children: [
      {
        type: 'paragraph',
        paragraph: { rich_text: [{ type: 'text', text: { content: 'Anlio connection check' } }] },
      },
    ],
  });
  const blockId = added.results[0]?.id;
  if (blockId) await notion.blocks.delete({ block_id: blockId });
}

/** Runs one connection check and turns Notion failures into plain messages. */
async function check<T>(workspaceId: string, stage: CheckStage, run: () => Promise<T>) {
  try {
    return await notionCall(`connect.${stage}`, run);
  } catch (error) {
    const code = isNotionClientError(error) ? error.code : undefined;
    logger.warn('onboarding.notion_check_failed', {
      workspace_id: workspaceId,
      stage,
      code,
      error: (error as Error).name,
    });
    throw toPlainError(stage, code);
  }
}

function toPlainError(stage: CheckStage, code: string | undefined): HttpError {
  if (code === 'unauthorized') {
    return new HttpError(400, 'Notion did not accept this key. Check you copied the whole secret.');
  }
  if (stage === 'page' && (code === 'object_not_found' || code === 'validation_error')) {
    return new HttpError(
      400,
      'Your integration cannot see this page yet. In Notion open the page, then ••• → Connections and add your integration.',
    );
  }
  if (code === 'restricted_resource' || (stage === 'write' && code === 'object_not_found')) {
    return new HttpError(
      400,
      'This integration can read but not write. In its settings turn on Read, Update and Insert content.',
    );
  }
  return new HttpError(502, 'Notion had a problem just now. Please try again in a minute.');
}

function workspaceNameOf(me: unknown): string {
  const bot = (me as { bot?: { workspace_name?: string | null } }).bot;
  return bot?.workspace_name || 'your Notion workspace';
}

function pageTitleOf(page: unknown): string {
  const properties = (page as { properties?: Record<string, unknown> }).properties ?? {};
  for (const value of Object.values(properties)) {
    const prop = value as { type?: string; title?: { plain_text?: string }[] };
    if (prop.type === 'title') {
      const title = prop.title
        ?.map((t) => t.plain_text ?? '')
        .join('')
        .trim();
      if (title) return title;
    }
  }
  return 'Untitled page';
}
