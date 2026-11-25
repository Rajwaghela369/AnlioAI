/**
 * Checks the NordHaus concept map against the live workspace.
 *
 *   npm run notion:verify
 *
 * Run it after any change in Notion. It names every mismatch, not just the
 * first, because a renamed property is silently ignored on a page create — so
 * without this check the seed would produce rows with empty columns.
 */

import 'dotenv/config';

import { verifyNordhausSchema } from '../src/lib/notion/nordhaus';

async function main() {
  const problems = await verifyNordhausSchema();

  if (problems.length === 0) {
    console.log('✓ The concept map matches the live NordHaus workspace.');
    return;
  }

  for (const p of problems) {
    console.error(`✗ ${p.concept.padEnd(10)} ${p.kind.padEnd(20)} ${p.detail}`);
  }
  console.error(`\n${problems.length} mismatch(es).`);
  process.exit(1);
}

void main();
