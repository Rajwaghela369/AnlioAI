import 'dotenv/config';

import { disconnectDb } from '@/lib/db/client';
import { discoverSchema } from '@/lib/supabase/discovery';
import { readOnlyUrlFor } from '@/lib/supabase/client';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const workspaceIndex = args.indexOf('--workspace');
  const urlIndex = args.indexOf('--url');
  const workspaceId = workspaceIndex >= 0 ? args[workspaceIndex + 1] : undefined;
  const directUrl = urlIndex >= 0 ? args[urlIndex + 1] : undefined;

  if ((workspaceId && directUrl) || (!workspaceId && !directUrl)) {
    throw new Error('Provide exactly one of --workspace <id> or --url <postgres url>');
  }

  try {
    const dbUrl = workspaceId ? await readOnlyUrlFor(workspaceId) : directUrl;
    if (!dbUrl) throw new Error('A database URL is required');
    const result = await discoverSchema(dbUrl);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    if (workspaceId) await disconnectDb();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
