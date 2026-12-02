import 'dotenv/config';

import { getDb, disconnectDb } from '@/lib/db/client';
import { buildBrain, syncWorkspace } from '@/lib/engine/sync';

// npm run brain:build [-- --workspace <id>] [--sync-only]
async function workspaceIdFromArgs(): Promise<string> {
  const index = process.argv.indexOf('--workspace');
  if (index > -1) return process.argv[index + 1];
  const demo = await getDb().workspace.findFirst({ where: { name: 'NordHaus Electronics', ownerUserId: null } });
  if (!demo) throw new Error('No NordHaus workspace; run npm run setup:nordhaus first');
  return demo.id;
}

async function main() {
  const workspaceId = await workspaceIdFromArgs();
  const sync = await syncWorkspace(workspaceId);
  console.log(`Synced: ${sync.documents} documents, ${sync.added} added, ${sync.unchanged} unchanged`);

  if (process.argv.includes('--sync-only') || sync.added === 0) return;
  console.log('Building the graph (cognify)…');
  await buildBrain(workspaceId);
  console.log('Brain ready.');
}

main()
  .catch((error: unknown) => {
    console.error(`Brain build failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
