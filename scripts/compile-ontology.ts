import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { logger } from '@/lib/logging/logger';
import { getOntologyDraft } from '@/lib/onboarding/ontology-step';
import { compileForCognee } from '@/lib/ontology/compile-cognee';

/** Compiles a workspace's ontology draft for Cognee and writes it to .tmp/ to inspect. No Cognee call. */
async function main() {
  const workspaceId = process.argv[2];
  if (!workspaceId) throw new Error('Usage: npm run ontology:compile -- <workspaceId>');

  const draft = await getOntologyDraft(workspaceId);
  if (!draft) throw new Error('This workspace has no ontology draft yet.');

  const compiled = compileForCognee(draft.ontology);
  const dir = path.join(process.cwd(), '.tmp', 'cognee');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'graph-model.json'), JSON.stringify(compiled.graphModel, null, 2));
  await writeFile(path.join(dir, 'ontology.ttl'), compiled.ontologyTurtle);
  console.log(`Wrote ${dir}/graph-model.json and ontology.ttl`);
  console.log(`${draft.ontology.types.length} classes, ${draft.ontology.relations.length} links`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error('ontology.compile_script_failed', { error: (error as Error).name });
    console.error((error as Error).message);
    process.exit(1);
  });
