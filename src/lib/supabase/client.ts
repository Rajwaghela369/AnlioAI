import { Pool, type PoolClient } from 'pg';

import { getCredential } from '@/lib/workspace/service';

const TIMEOUT_MS = 10_000;

export async function withReadOnlyClient<T>(
  dbUrl: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = new Pool({
    connectionString: dbUrl,
    max: 1,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: TIMEOUT_MS,
    statement_timeout: TIMEOUT_MS,
    query_timeout: TIMEOUT_MS,
  });
  let client: PoolClient | undefined;

  try {
    client = await pool.connect();
    await client.query('begin read only');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    if (client) {
      try {
        await client.query('rollback');
      } catch {
        // The connection may already have been closed by the server.
      }
    }
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

export type ReadOnlySession = {
  query<T extends Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
};

/**
 * One connection kept for a short session (e.g. one chat turn), opened on first use. Each query
 * runs in its own read-only transaction; queries run one at a time on the shared connection.
 */
export function openReadOnlySession(dbUrl: string): ReadOnlySession {
  let pool: Pool | undefined;
  let client: Promise<PoolClient> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const connect = () => {
    pool ??= new Pool({
      connectionString: dbUrl,
      max: 1,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: TIMEOUT_MS,
      statement_timeout: TIMEOUT_MS,
      query_timeout: TIMEOUT_MS,
    });
    client ??= pool.connect();
    return client;
  };

  return {
    query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const run = queue.then(async () => {
        const c = await connect();
        await c.query('begin read only');
        try {
          const result = await c.query<T>(text, params);
          await c.query('commit');
          return result.rows;
        } catch (error) {
          await c.query('rollback').catch(() => undefined);
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
    async close() {
      await queue;
      if (client) (await client.catch(() => undefined))?.release();
      await pool?.end();
    },
  };
}

export async function readOnlyUrlFor(workspaceId: string): Promise<string> {
  const dbUrl = await getCredential(workspaceId, 'supabase_db_url');
  if (!dbUrl) {
    throw new Error(`Workspace ${workspaceId} has no Supabase database URL configured`);
  }
  return dbUrl;
}
