import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { getEnv } from '@/lib/config/env';

/**
 * Our own Neon database. It holds session management only — no business
 * records. The HTTP driver suits route handlers; the worker's deletion job and
 * sweeper need `select ... for update skip locked`, so they open a pooled
 * connection instead (added with the session service).
 */

let cached: ReturnType<typeof build> | undefined;

function build() {
  const sql = neon(getEnv().DATABASE_URL);
  return drizzle(sql);
}

export function getDb() {
  cached ??= build();
  return cached;
}

export async function pingDb(): Promise<{ now: string; version: string }> {
  const sql = neon(getEnv().DATABASE_URL);
  const rows = (await sql`select now() as now, version() as version`) as Array<{
    now: string;
    version: string;
  }>;
  return { now: String(rows[0].now), version: String(rows[0].version).split(' ')[1] ?? 'unknown' };
}
