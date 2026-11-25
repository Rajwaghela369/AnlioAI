/**
 * Seeds the NordHaus demo workspace.
 *
 *   npm run seed:nordhaus -- --dry-run     # count what would change
 *   npm run seed:nordhaus                  # write it
 *   npm run seed:nordhaus -- --seed 42     # a different but repeatable shop
 *   npm run seed:nordhaus -- --small       # a quick subset for development
 *
 * Safe to re-run: rows are matched on their business key and updated.
 */

import 'dotenv/config';

import { DEFAULT_VOLUMES, seedNordhaus, type SeedVolumes } from '../src/lib/notion/seed-nordhaus';

function flagValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const small = process.argv.includes('--small');
  const seed = Number(flagValue('seed') ?? 20261125);

  const volumes: Partial<SeedVolumes> = small
    ? { customers: 5, products: 6, orders: 10, tickets: 5 }
    : {};

  const effective = { ...DEFAULT_VOLUMES, ...volumes };
  console.log(
    `${dryRun ? 'Dry run' : 'Seeding'} with seed ${seed}: ` +
      `${effective.customers} customers, ${effective.products} products, ` +
      `${effective.orders} orders, ${effective.tickets} tickets, 2 policy versions.`,
  );
  if (!dryRun) console.log('Notion allows ~3 requests/second, so this takes a few minutes.\n');

  const result = await seedNordhaus({ seed, volumes, dryRun });

  console.log('');
  for (const [concept, counts] of Object.entries(result)) {
    console.log(`  ${concept.padEnd(12)} created ${counts.created}, updated ${counts.updated}`);
  }

  const created = Object.values(result).reduce((n, r) => n + r.created, 0);
  const updated = Object.values(result).reduce((n, r) => n + r.updated, 0);
  console.log(`\n${dryRun ? 'Would create' : 'Created'} ${created}, ${dryRun ? 'would update' : 'updated'} ${updated}.`);
}

main().catch((error) => {
  console.error(`\n✗ ${(error as Error).message}`);
  process.exit(1);
});
