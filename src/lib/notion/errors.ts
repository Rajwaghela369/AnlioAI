import { isNotionClientError } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';

/** Turns a Notion failure into a plain message for the owner; HttpErrors pass through. */
export function toNotionHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const code = isNotionClientError(error) ? error.code : undefined;
  if (code === 'unauthorized') {
    return new HttpError(409, 'Notion no longer accepts your key. Connect Notion again.');
  }
  if (code === 'object_not_found') {
    return new HttpError(
      409,
      'We cannot see your back office page any more. In Notion add your integration to it again (••• → Connections).',
    );
  }
  if (code === 'restricted_resource') {
    return new HttpError(
      400,
      'Your integration may not change this. Turn on Read, Update and Insert content in its settings.',
    );
  }
  if (code === 'validation_error') {
    return new HttpError(
      400,
      'Notion refused this change. Check the fields you picked and try again.',
    );
  }
  return new HttpError(502, 'Notion had a problem just now. Please try again in a minute.');
}

/** Logs a failed Notion step (codes only) and rethrows it as a plain HttpError. */
export async function withNotion<T>(
  event: string,
  workspaceId: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // A cancelled request (e.g. the page was left) is not a Notion failure.
    if ((error as Error).name === 'AbortError') throw error;
    if (!(error instanceof HttpError)) {
      logger.error(event, {
        workspace_id: workspaceId,
        code: isNotionClientError(error) ? error.code : undefined,
        error: (error as Error).name,
      });
    }
    throw toNotionHttpError(error);
  }
}
