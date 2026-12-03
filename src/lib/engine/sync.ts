import { addTexts, cognify, waitForCognify } from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { ontologySchema, type Ontology } from '@/lib/ontology/schema';
import { readOnlyUrlFor, withReadOnlyClient } from '@/lib/supabase/client';
import { registerResource, requireUsableWorkspace } from '@/lib/workspace/service';
import { datasetNameFor } from './dataset';
import { readRecords } from './read';
import { renderDocuments, type MemoryDocument } from './render';

const BATCH = 25;

export type SyncResult = { documents: number; added: number; unchanged: number };

export async function latestOntology(workspaceId: string): Promise<Ontology> {
  const row = await getDb().workspaceOntology.findFirst({
    where: { workspaceId },
    orderBy: { version: 'desc' },
  });
  if (!row) throw new Error(`Workspace ${workspaceId} has no ontology yet`);
  return ontologySchema.parse(row.spec);
}

/** Reads the client's data through the ontology and adds new or changed records to Cognee. */
export async function syncWorkspace(workspaceId: string): Promise<SyncResult> {
  await requireUsableWorkspace(workspaceId);
  const ontology = await latestOntology(workspaceId);
  const dataset = datasetNameFor(workspaceId);
  const brain = await brainFor(workspaceId);

  const url = await readOnlyUrlFor(workspaceId);
  const records = await withReadOnlyClient(url, (client) => readRecords(client, ontology));
  const docs = renderDocuments(ontology, records);

  const known = new Map(
    (await getDb().memoryRecord.findMany({ where: { workspaceId } })).map((r) => [
      r.recordKey,
      r.contentHash,
    ]),
  );
  const pending = docs.filter((d) => known.get(d.recordKey) !== d.hash);

  if (pending.length > 0) await registerResource(workspaceId, 'cognee_dataset', dataset);

  for (const group of groupByNodeSet(pending)) {
    for (let i = 0; i < group.length; i += BATCH) {
      const batch = group.slice(i, i + BATCH);
      const { dataIds } = await addTexts(brain, {
        dataset,
        texts: batch.map((d) => d.text),
        nodeSet: batch[0].nodeSet,
      });
      await saveIndex(workspaceId, ontology.version, batch, dataIds);
    }
  }

  const result = {
    documents: docs.length,
    added: pending.length,
    unchanged: docs.length - pending.length,
  };
  logger.info('engine.synced', { workspace_id: workspaceId, ...result });
  return result;
}

/** Builds the graph over what was added. Long running. */
export async function buildBrain(workspaceId: string): Promise<void> {
  const brain = await brainFor(workspaceId);
  const { datasetId } = await cognify(brain, { dataset: datasetNameFor(workspaceId) });
  await waitForCognify(brain, datasetId);
  logger.info('engine.brain_built', { workspace_id: workspaceId });
}

/** One add call per node set, since `nodeSet` applies to the whole call. */
function groupByNodeSet(docs: MemoryDocument[]): MemoryDocument[][] {
  const groups = new Map<string, MemoryDocument[]>();
  for (const doc of docs) {
    const key = doc.nodeSet.join('|');
    groups.set(key, [...(groups.get(key) ?? []), doc]);
  }
  return [...groups.values()];
}

async function saveIndex(
  workspaceId: string,
  ontologyVersion: number,
  docs: MemoryDocument[],
  dataIds: string[],
): Promise<void> {
  await getDb().$transaction(
    docs.map((doc, i) =>
      getDb().memoryRecord.upsert({
        where: { workspaceId_recordKey: { workspaceId, recordKey: doc.recordKey } },
        create: {
          workspaceId,
          recordKey: doc.recordKey,
          cogneeDataId: dataIds[i],
          contentHash: doc.hash,
          ontologyVersion,
        },
        update: {
          cogneeDataId: dataIds[i],
          contentHash: doc.hash,
          ontologyVersion,
          syncedAt: new Date(),
        },
      }),
    ),
  );
}
