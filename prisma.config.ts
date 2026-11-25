import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration (migrate, db, generate, studio).
 *
 * Migrations run over the DIRECT (unpooled) Neon URL. Neon's pooled endpoint
 * is PgBouncer in transaction mode, which does not support the session-level
 * statements and advisory locks Migrate needs. The pooled URL stays in
 * DATABASE_URL for the application itself.
 */

const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (url?.includes('-pooler')) {
  throw new Error(
    'Prisma Migrate is pointed at the pooled Neon endpoint. Set DIRECT_URL to ' +
      'the same connection string with "-pooler" removed from the host.',
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url,
  },
});
