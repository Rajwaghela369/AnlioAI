import { escapeIdentifier } from 'pg';
import { HttpError } from '@/lib/api/http';
import { withReadOnlyClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logging/logger';

export const MAX_TABLES = 25;

type AccessRow = {
  superuser: boolean;
  bypassRls: boolean;
  readOnlyDefault: string;
  canCreate: boolean;
  writableTables: number;
};

/**
 * Proves the user can only read, by checking its privileges (we never try a write).
 * Returns the visible public tables that look empty, as non-blocking warnings.
 */
export async function checkReadOnlyAccess(dbUrl: string): Promise<{ emptyTables: string[] }> {
  try {
    return await withReadOnlyClient(dbUrl, async (client) => {
      const { rows } = await client.query<AccessRow>(
        `select r.rolsuper as superuser,
                r.rolbypassrls as "bypassRls",
                current_setting('default_transaction_read_only') as "readOnlyDefault",
                has_schema_privilege(current_user, 'public', 'CREATE') as "canCreate",
                (select count(*)::int from pg_class c
                  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
                    and has_table_privilege(current_user, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE'))
                as "writableTables"
           from pg_roles r
          where r.rolname = current_user`,
      );
      assertReadOnly(rows[0]);

      const tables = await client.query<{ name: string }>(
        `select c.relname as name from pg_class c
          where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
            and has_table_privilege(current_user, c.oid, 'SELECT')
          order by c.relname`,
      );
      if (tables.rows.length === 0) {
        throw new HttpError(
          422,
          'The read-only user cannot see any tables in the public schema. Run the script again.',
        );
      }
      if (tables.rows.length > MAX_TABLES) {
        throw new HttpError(
          422,
          `Your public schema has ${tables.rows.length} tables; Anlio AI supports up to ${MAX_TABLES} for now.`,
        );
      }

      const emptyTables: string[] = [];
      for (const { name } of tables.rows) {
        const res = await client.query<{ has: boolean }>(
          `select exists (select 1 from public.${escapeIdentifier(name)}) as has`,
        );
        if (!res.rows[0]?.has) emptyTables.push(name);
      }
      return { emptyTables };
    });
  } catch (error) {
    throw toHttpError(error);
  }
}

function assertReadOnly(row: AccessRow | undefined) {
  const canWrite =
    !row || row.superuser || row.bypassRls || row.canCreate || row.writableTables > 0;
  if (canWrite) {
    throw new HttpError(
      422,
      'This user can change your data. Anlio AI needs the read-only user from the script.',
    );
  }
  if (row.readOnlyDefault !== 'on') {
    throw new HttpError(422, 'The read-only setup is incomplete. Run the whole script again.');
  }
}

/** Turns driver errors into plain messages; the details go to the log only. */
function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const err = error as { code?: string; message?: string };
  const message = err.message ?? '';
  logger.error('onboarding.supabase_connect_failed', { code: err.code ?? 'unknown' });

  if (err.code === '28P01' || /password authentication failed/i.test(message)) {
    return new HttpError(400, 'Wrong user or password. Use the password shown in the script.');
  }
  if (/tenant or user not found/i.test(message)) {
    return new HttpError(
      400,
      'Supabase did not recognise the user. Check the project ref and that the script ran.',
    );
  }
  if (
    ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(err.code ?? '') ||
    /timeout/i.test(message)
  ) {
    return new HttpError(502, 'We could not reach your database. Check the address and try again.');
  }
  return new HttpError(502, 'Your database refused the connection. Please try again.');
}
