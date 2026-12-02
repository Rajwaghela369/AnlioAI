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

export async function readOnlyUrlFor(workspaceId: string): Promise<string> {
  const dbUrl = await getCredential(workspaceId, 'supabase_db_url');
  if (!dbUrl) {
    throw new Error(`Workspace ${workspaceId} has no Supabase database URL configured`);
  }
  return dbUrl;
}
