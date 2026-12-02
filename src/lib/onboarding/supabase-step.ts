import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '@/lib/api/http';
import { getEnv } from '@/lib/config/env';
import { logger } from '@/lib/logging/logger';
import { checkReadOnlyAccess } from '@/lib/supabase/access-check';
import { parseConnectionString } from '@/lib/supabase/connection-string';
import { discoverSchema } from '@/lib/supabase/discovery';
import { setCredential } from '@/lib/workspace/service';
import { guessColumnFlag } from './column-flags';
import { getOnboarding, goToStep, saveDraft } from './state';
import { stepIndex } from './steps';
import {
  supabaseDraftSchema,
  type ColumnFlag,
  type ConnectSupabaseView,
  type SupabaseDraft,
} from './supabase-types';

const PASSWORD_PLACEHOLDER = 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD';

/** Stable per workspace, so reloading the page doesn't change the password; never stored. */
function readOnlyPassword(workspaceId: string): string {
  return createHmac('sha256', getEnv().SESSION_MASTER_KEY)
    .update(`readonly-password:${workspaceId}`)
    .digest('base64url')
    .slice(0, 32);
}

async function readOnlyScript(password: string): Promise<string> {
  const sql = await readFile(path.join(process.cwd(), 'supabase/readonly-role.sql'), 'utf8');
  const body = sql.replace(/^(--.*\n)+/, '').replaceAll(PASSWORD_PLACEHOLDER, password);
  const header = [
    '-- Anlio AI: read-only access. Run it in Supabase → SQL Editor.',
    '-- Run it again after you add tables, so they can be read too.',
  ].join('\n');
  return `${header}\n${body}`;
}

export async function getSupabaseDraft(workspaceId: string): Promise<SupabaseDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const parsed = supabaseDraftSchema.safeParse(drafts.supabase);
  return parsed.success ? parsed.data : null;
}

export async function getConnectSupabaseView(workspaceId: string): Promise<ConnectSupabaseView> {
  const password = readOnlyPassword(workspaceId);
  return {
    script: await readOnlyScript(password),
    password,
    draft: await getSupabaseDraft(workspaceId),
  };
}

/** Checks the pasted URI, stores it encrypted and saves what we found as the draft. */
export async function connectSupabase(
  workspaceId: string,
  connectionString: string,
): Promise<SupabaseDraft> {
  const connection = parseConnectionString(connectionString);
  const { emptyTables } = await checkReadOnlyAccess(connection.url);

  const schema = await discoverSchema(connection.url, { schema: 'public', sampleRows: 0 });
  const draft: SupabaseDraft = {
    projectRef: connection.projectRef,
    host: connection.host,
    connectedAt: new Date().toISOString(),
    tables: schema.tables.map((table) => ({
      name: table.name,
      comment: table.comment,
      rowEstimate: Math.max(0, Math.round(table.rowEstimate)),
      columns: table.columns.map((column) => ({
        name: column.name,
        dataType: column.dataType,
        flag: guessColumnFlag(column.name),
      })),
    })),
    warnings: emptyTables.map(
      (name) =>
        `"${name}" looks empty to the read-only user. If it has data, run the script again.`,
    ),
  };

  await setCredential(workspaceId, 'supabase_db_url', connection.url);
  await saveDraft(workspaceId, 'supabase', draft);
  logger.info('onboarding.supabase_connected', {
    workspace_id: workspaceId,
    region: connection.region,
    tables: draft.tables.length,
  });
  return draft;
}

/** Saves the owner's column flags and moves on to the next step. */
export async function confirmSupabase(
  workspaceId: string,
  flags: Record<string, ColumnFlag>,
): Promise<{ next: string }> {
  const draft = await getSupabaseDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Connect your database first.');

  const known = new Set(draft.tables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}`)));
  const unknown = Object.keys(flags).find((key) => !known.has(key));
  if (unknown) {
    throw new HttpError(400, `Unknown column "${unknown}". Reload the page and try again.`);
  }

  const updated: SupabaseDraft = {
    ...draft,
    tables: draft.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => ({ ...c, flag: flags[`${t.name}.${c.name}`] ?? c.flag })),
    })),
  };
  await saveDraft(workspaceId, 'supabase', updated);

  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(step) < stepIndex('describe_business')) {
    await goToStep(workspaceId, 'describe_business');
  }
  return { next: '/onboarding/describe_business' };
}
