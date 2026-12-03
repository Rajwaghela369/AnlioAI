import 'dotenv/config';

import { disconnectDb, getDb } from '@/lib/db/client';
import { recall, recallText } from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { customerTag, datasetNameFor } from '@/lib/engine/dataset';

const WORKSPACE_NAME = 'NordHaus Electronics';

function parseArgs(args: string[]): { query: string; customer?: string; workspace?: string } {
  const queryParts: string[] = [];
  let customer: string | undefined;
  let workspace: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--customer') customer = args[++index];
    else if (arg === '--workspace') workspace = args[++index];
    else queryParts.push(arg);
  }

  const query = queryParts.join(' ').trim();
  if (!query)
    throw new Error('Usage: npm run cognee:ask -- "question" [--customer X] [--workspace ID]');
  return { query, customer, workspace };
}

async function main(): Promise<void> {
  const { query, customer, workspace } = parseArgs(process.argv.slice(2));
  const workspaceId =
    workspace ??
    (
      await getDb().workspace.findFirst({
        where: { name: WORKSPACE_NAME, ownerUserId: null },
        select: { id: true },
      })
    )?.id;

  if (!workspaceId) throw new Error(`Workspace not found: ${WORKSPACE_NAME}`);

  const result = await recall(await brainFor(workspaceId), {
    dataset: datasetNameFor(workspaceId),
    query,
    nodeName: customer ? [customerTag(customer)] : undefined,
  });
  const answer = recallText(result).trim();
  console.log(answer || 'No answer');
}

main()
  .catch((error: unknown) => {
    console.error((error as Error).message);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
