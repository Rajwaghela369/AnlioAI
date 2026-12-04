import 'dotenv/config';

import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';

import { getEnv } from '@/lib/config/env';
import { platformBrain } from '@/lib/cognee/connection';
import { disconnectDb, getDb } from '@/lib/db/client';
import { nordhausOntology } from '@/lib/ontology/nordhaus';
import { activateWorkspace, createWorkspace, setCredential } from '@/lib/workspace/service';

export const NORDHAUS_WORKSPACE_NAME = 'NordHaus Electronics';

/** Creates the read-only role on our demo Supabase and returns its connection URL. */
async function createReadOnlyRole(adminUrl: string): Promise<{ url: string; projectRef: string }> {
  const password = randomBytes(24).toString('hex');
  const sql = (
    await readFile(join(process.cwd(), 'supabase/readonly-role.sql'), 'utf8')
  ).replaceAll('REPLACE_WITH_A_LONG_RANDOM_PASSWORD', password);

  const admin = new Client({ connectionString: adminUrl, ssl: { rejectUnauthorized: false } });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }

  const url = new URL(adminUrl);
  const projectRef = url.username.split('.')[1];
  url.username = `anlio_readonly.${projectRef}`;
  url.password = password;
  return { url: url.toString(), projectRef };
}

async function findOrCreateWorkspace(): Promise<string> {
  const existing = await getDb().workspace.findFirst({
    where: { name: NORDHAUS_WORKSPACE_NAME, ownerUserId: null },
  });
  return existing?.id ?? (await createWorkspace({ name: NORDHAUS_WORKSPACE_NAME })).id;
}

async function main() {
  const adminUrl = getEnv().DEMO_SUPABASE_ADMIN_URL;
  if (!adminUrl) throw new Error('DEMO_SUPABASE_ADMIN_URL is not set');

  const { url, projectRef } = await createReadOnlyRole(adminUrl);
  const workspaceId = await findOrCreateWorkspace();

  await getDb().workspace.update({
    where: { id: workspaceId },
    data: { supabaseProjectRef: projectRef },
  });
  await setCredential(workspaceId, 'supabase_db_url', url);
  // The demo workspace uses our own test Cognee; real businesses connect theirs in onboarding.
  const brain = platformBrain();
  if (!brain)
    throw new Error('COGNEE_BASE_URL and COGNEE_API_KEY are needed for the demo workspace');
  await setCredential(workspaceId, 'cognee_connection', JSON.stringify(brain));
  await getDb().workspaceOntology.upsert({
    where: { workspaceId_version: { workspaceId, version: nordhausOntology.version } },
    create: { workspaceId, version: nordhausOntology.version, spec: nordhausOntology },
    update: { spec: nordhausOntology },
  });
  await activateWorkspace(workspaceId);

  console.log(`NordHaus workspace ready: ${workspaceId}`);
}

main()
  .catch((error: unknown) => {
    console.error(`Setup failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
