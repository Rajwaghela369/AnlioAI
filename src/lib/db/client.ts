import { PrismaNeon } from '@prisma/adapter-neon';
import { neon } from '@neondatabase/serverless';
import { getEnv } from '@/lib/config/env';
import { PrismaClient } from '@/generated/prisma/client';

/**
 * Our own Neon database, through Prisma.
 *
 * It holds session management only — no business records. The pooled Neon
 * endpoint (`DATABASE_URL`) serves the application; migrations use the direct
 * endpoint (`DIRECT_URL`) via prisma.config.ts, because Neon's pooler is
 * PgBouncer in transaction mode and Migrate needs session-level statements.
 *
 * In development the client is cached on `globalThis`, so Next.js hot reloads
 * do not open a new pool on every edit.
 */

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function build(): PrismaClient {
  const env = getEnv();
  const adapter = new PrismaNeon({ connectionString: env.DATABASE_URL });

  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export function getDb(): PrismaClient {
  globalForPrisma.prisma ??= build();
  return globalForPrisma.prisma;
}

export async function disconnectDb(): Promise<void> {
  if (globalForPrisma.prisma) {
    await globalForPrisma.prisma.$disconnect();
    globalForPrisma.prisma = undefined;
  }
}

/** Liveness check used by `npm run check:infra`. */
export async function pingDb(): Promise<{ now: string; version: string }> {
  const sql = neon(getEnv().DATABASE_URL);
  const rows = (await sql`select now() as now, version() as version`) as Array<{
    now: string;
    version: string;
  }>;
  return { now: String(rows[0].now), version: String(rows[0].version).split(' ')[1] ?? 'unknown' };
}
