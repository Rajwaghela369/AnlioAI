import { Client, isNotionClientError, APIErrorCode, ClientErrorCode } from '@notionhq/client';
import { getEnv } from '@/lib/config/env';
import { logger } from '@/lib/logging/logger';

/**
 * Notion access. A business's own integration comes from `notionFor(workspaceId)`;
 * `getPlatformNotion()` is our demo workspace, for seed scripts only.
 * Every call is paced (about three per second) and retried on 429, 5xx and conflicts.
 */

const RATE_LIMIT_PER_SECOND = 3;
const MIN_GAP_MS = 1000 / RATE_LIMIT_PER_SECOND;
const MAX_RETRIES = 5;

/**
 * The SDK's own default API version is used deliberately. Pinning the old
 * `2022-06-28` predates data sources, and in this workspace a database's ID and
 * its data source's ID differ — relation properties point at the data source,
 * and page creation needs the data source as parent. On the old version those
 * calls fail, which is what first showed up as unreadable row counts.
 */
export function clientForToken(token: string): Client {
  return new Client({ auth: token });
}

let platform: Client | undefined;

/** Our own demo workspace, for seed scripts. Never for a client business. */
export function getPlatformNotion(): Client {
  const token = getEnv().NOTION_TOKEN;
  if (!token) {
    throw new Error('NOTION_TOKEN is not set; it is required for Notion mode and the seed script');
  }
  platform ??= clientForToken(token);
  return platform;
}

/** Serializes every Notion call and keeps them under the rate limit. */
let chain: Promise<unknown> = Promise.resolve();
let lastCallAt = 0;

async function paced<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, lastCallAt + MIN_GAP_MS - Date.now());
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return fn();
  });

  // Keep the chain alive even when this call rejects.
  chain = run.catch(() => undefined);
  return run;
}

const RETRYABLE = new Set<string>([
  APIErrorCode.RateLimited,
  APIErrorCode.InternalServerError,
  APIErrorCode.ServiceUnavailable,
  APIErrorCode.ConflictError,
  ClientErrorCode.RequestTimeout,
]);

/**
 * Runs a Notion call with pacing and retries.
 *
 * `label` is a short operation name for logs — never page content, so a log
 * line can say what failed without saying what was in it.
 */
export async function notionCall<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      return await paced(fn);
    } catch (error) {
      lastError = error;

      if (!isNotionClientError(error) || !RETRYABLE.has(error.code)) throw error;

      if (attempt === MAX_RETRIES) break;

      // Notion tells us how long to wait when it rate-limits; believe it.
      const retryAfter =
        'headers' in error && error.headers instanceof Headers
          ? Number(error.headers.get('retry-after')) * 1000
          : NaN;
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2 ** attempt * 250;

      logger.warn('notion.retrying', { label, code: error.code, attempt, delay_ms: delay });
      await sleep(delay);
    }
  }

  throw lastError;
}

/** Walks a paginated Notion endpoint to the end. */
export async function collectAll<T>(
  label: string,
  fetchPage: (cursor?: string) => Promise<{ results: T[]; next_cursor: string | null }>,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;

  do {
    const page = await notionCall(label, () => fetchPage(cursor));
    out.push(...page.results);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);

  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
