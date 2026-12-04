import {
  addTexts,
  cognify,
  deleteOntology,
  uploadOntology,
  waitForCognify,
} from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { compileForCognee } from '@/lib/ontology/compile-cognee';
import { ontologySchema, type Ontology } from '@/lib/ontology/schema';
import { readOnlyUrlFor, withReadOnlyClient } from '@/lib/supabase/client';
import { registerResource, requireUsableWorkspace } from '@/lib/workspace/service';
import { datasetNameFor } from './dataset';
import { readRecords, type RecordsByType } from './read';
import { renderDocuments, type MemoryDocument } from './render';

const BATCH = 25;
const BUILD_LIMIT_MS = 15 * 60_000;

export type SyncResult = {
  documents: number;
  added: number;
  unchanged: number;
  /** The records read this run, for example questions; not stored. */
  records: RecordsByType;
};

/** Key of the business's ontology file in their Cognee. */
export const ontologyKeyFor = (workspaceId: string) => `anlio-${workspaceId}`;

export async function latestOntology(workspaceId: string): Promise<Ontology> {
  const row = await getDb().workspaceOntology.findFirst({
    where: { workspaceId },
    orderBy: { version: 'desc' },
  });
  if (!row) throw new Error(`Workspace ${workspaceId} has no ontology yet`);
  return ontologySchema.parse(row.spec);
}

/** Reads the client's data through the ontology and adds new or changed records to Cognee. */
export async function syncWorkspace(
  workspaceId: string,
  onProgress?: (added: number, pending: number) => Promise<void>,
): Promise<SyncResult> {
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
  let added = 0;
  await onProgress?.(added, pending.length);

  for (const group of groupByNodeSet(pending)) {
    for (let i = 0; i < group.length; i += BATCH) {
      const batch = group.slice(i, i + BATCH);
      const { dataIds } = await addTexts(brain, {
        dataset,
        texts: batch.map((d) => d.text),
        nodeSet: batch[0].nodeSet,
      });
      await saveIndex(workspaceId, ontology.version, batch, dataIds);
      added += batch.length;
      await onProgress?.(added, pending.length);
    }
  }

  const counts = {
    documents: docs.length,
    added: pending.length,
    unchanged: docs.length - pending.length,
  };
  logger.info('engine.synced', { workspace_id: workspaceId, ...counts });
  return { ...counts, records };
}

/** Builds the graph over what was added, with the owner's ontology file and extraction prompt. Long running. */
export async function buildBrain(workspaceId: string): Promise<void> {
  const brain = await brainFor(workspaceId);
  const compiled = compileForCognee(await latestOntology(workspaceId));
  const key = ontologyKeyFor(workspaceId);

  await deleteOntology(brain, key);
  await registerResource(workspaceId, 'cognee_ontology', key);
  await uploadOntology(brain, {
    key,
    turtle: compiled.ontologyTurtle,
    description: 'Anlio ontology',
  });

  const { datasetId } = await cognify(brain, {
    dataset: datasetNameFor(workspaceId),
    ontologyKeys: [key],
    customPrompt: compiled.extractionPrompt,
  });
  await waitForCognify(brain, datasetId, { timeoutMs: BUILD_LIMIT_MS, intervalMs: 5_000 });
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

/**
 * Adds short memories (e.g. request outcomes) to one customer's part of the brain, then starts
 * a graph update in the background; Cognee only processes the new texts.
 */
export async function addMemories(
  workspaceId: string,
  memories: { nodeSet: string[]; text: string }[],
): Promise<void> {
  if (memories.length === 0) return;
  const brain = await brainFor(workspaceId);
  const dataset = datasetNameFor(workspaceId);
  for (const memory of memories) {
    await addTexts(brain, { dataset, texts: [memory.text], nodeSet: memory.nodeSet });
  }
  const compiled = compileForCognee(await latestOntology(workspaceId));
  await cognify(brain, {
    dataset,
    ontologyKeys: [ontologyKeyFor(workspaceId)],
    customPrompt: compiled.extractionPrompt,
  });
  logger.info('engine.memories_added', { workspace_id: workspaceId, count: memories.length });
}
