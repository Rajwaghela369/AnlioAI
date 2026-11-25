import { PrismaPg } from '@prisma/adapter-pg';
import { neon } from '@neondatabase/serverless';
import { getEnv } from '@/lib/config/env';
import { PrismaClient } from '@/generated/prisma/client';

/**
 * Our own Neon database, through Prisma.
 *
 * It holds session management only — no business records.
 *
 * **Why node-postgres and not the Neon HTTP driver.** The sweeper claims rows
 * with `select … for update skip locked`, which only means anything inside a
 * real transaction holding a real connection. Over Neon's HTTP driver each
 * statement is its own implicit transaction, so the lock is released the moment
 * the select returns and two sweeper runs happily claim the same session —
 * which is exactly what the concurrency test caught. `@prisma/adapter-pg` keeps
 * a TCP connection, so the lock holds for the length of the transaction.
 *
 * The app runs on a Node host (Railway, Render, Fly, a VPS), so a pooled TCP
 * connection is the right shape anyway. `DATABASE_URL` is Neon's pooled
 * endpoint; migrations use the direct one via prisma.config.ts.
 *
 * In development the client is cached on `globalThis`, so Next.js hot reloads
 * do not open a new pool on every edit.
 */

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function build(): PrismaClient {
  const env = getEnv();
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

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

/**
 * Liveness check used by `npm run check:infra`. Deliberately uses the HTTP
 * driver: it answers without opening a pool, which is all a health check needs.
 */
export async function pingDb(): Promise<{ now: string; version: string }> {
  const sql = neon(getEnv().DATABASE_URL);
  const rows = (await sql`select now() as now, version() as version`) as Array<{
    now: string;
    version: string;
  }>;
  return { now: String(rows[0].now), version: String(rows[0].version).split(' ')[1] ?? 'unknown' };
}
