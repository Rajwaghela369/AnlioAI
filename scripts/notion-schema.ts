/**
 * Reads the NordHaus workspace and writes down what is actually there.
 *
 *   npm run notion:schema            # print a summary
 *   npm run notion:schema -- --write # also write docs/notion-schema.json
 *
 * The seed script and the Notion data source are checked against this file, so
 * a renamed database or property fails loudly with the name that changed,
 * instead of writing to the wrong place or silently dropping a value.
 */

import 'dotenv/config';
import { writeFileSync } from 'node:fs';

import { getEnv } from '../src/lib/config/env';
import { collectAll, getPlatformNotion, notionCall } from '../src/lib/notion/client';

type PropertyInfo = {
  type: string;
  /** Option names for select, multi_select and status properties. */
  options?: string[];
  /** The related database's ID, for relation properties. */
  relatedTo?: string;
};

type DatabaseInfo = {
  /** The database's own ID — what a notion.so URL contains. */
  id: string;
  /**
   * The data source's ID, which is what the API actually needs: relation
   * properties point at it, queries take it, and a new page's parent is it.
   * In this workspace the two differ, so both are recorded.
   */
  dataSourceId: string;
  title: string;
  parentPageId?: string;
  properties: Record<string, PropertyInfo>;
  rowCount: number;
};

async function main() {
  const env = getEnv();
  const root = env.NORDHAUS_ROOT_PAGE_ID;

  if (!root) {
    console.error('NORDHAUS_ROOT_PAGE_ID is not set. See .env.example.');
    process.exit(1);
  }

  const notion = getPlatformNotion();

  // Every database the integration can see. Search is the only way to find
  // them: there is no "list children recursively" endpoint.
  const found = await collectAll('search.databases', (cursor) =>
    notion
      .search({
        filter: { property: 'object', value: 'data_source' },
        page_size: 100,
        start_cursor: cursor,
      })
      .then((r) => ({ results: r.results, next_cursor: r.next_cursor })),
  );

  const databases: DatabaseInfo[] = [];

  for (const item of found) {
    if (!('properties' in item)) continue;

    const title = plainTitle(item);
    const properties: Record<string, PropertyInfo> = {};

    for (const [name, prop] of Object.entries(
      item.properties as Record<string, Record<string, unknown>>,
    )) {
      const info: PropertyInfo = { type: String(prop.type) };

      const config = prop[info.type] as Record<string, unknown> | undefined;
      if (config && Array.isArray(config.options)) {
        info.options = (config.options as Array<{ name: string }>).map((o) => o.name);
      }
      if (config && typeof config.data_source_id === 'string') {
        info.relatedTo = config.data_source_id;
      } else if (config && typeof config.database_id === 'string') {
        info.relatedTo = config.database_id;
      }

      properties[name] = info;
    }

    // On API version 2025-09-03 a `data_source` search result's own `id` is
    // the data source ID, and its parent is the database that holds it. That
    // is the pair everything else needs.
    databases.push({
      id: databaseIdOf(item) ?? '(unknown)',
      dataSourceId: item.id,
      title,
      parentPageId: pageParentOf(item),
      properties,
      rowCount: await countRows(item.id),
    });
  }

  databases.sort((a, b) => a.title.localeCompare(b.title));

  for (const db of databases) {
    const rows = db.rowCount < 0 ? 'unreadable' : `${db.rowCount} row(s)`;
    console.log(`\n${db.title} — ${rows}`);
    console.log(`  database   : ${db.id}`);
    console.log(`  dataSource : ${db.dataSourceId}`);
    for (const [name, info] of Object.entries(db.properties)) {
      const extra = info.options
        ? ` [${info.options.join(', ')}]`
        : info.relatedTo
          ? ` → ${info.relatedTo}`
          : '';
      console.log(`  - ${name}: ${info.type}${extra}`);
    }
  }

  console.log(`\n${databases.length} database(s) visible to the integration.`);

  if (process.argv.includes('--write')) {
    const path = 'docs/notion-schema.json';
    writeFileSync(path, `${JSON.stringify({ databases }, null, 2)}\n`);
    console.log(`Wrote ${path}`);
  }
}

/** A real count, by paging to the end. Returns -1 if the query fails. */
async function countRows(dataSourceId: string): Promise<number> {
  try {
    const rows = await collectAll('dataSources.query', (cursor) =>
      getPlatformNotion()
        .dataSources.query({ data_source_id: dataSourceId, page_size: 100, start_cursor: cursor })
        .then((r) => ({ results: r.results, next_cursor: r.next_cursor })),
    );
    return rows.length;
  } catch {
    return -1;
  }
}

function plainTitle(item: Record<string, unknown>): string {
  const title = item.title as Array<{ plain_text?: string }> | undefined;
  const fromTitle = title?.map((t) => t.plain_text ?? '').join('');
  if (fromTitle) return fromTitle;

  const name = (item.name as Array<{ plain_text?: string }> | undefined)
    ?.map((t) => t.plain_text ?? '')
    .join('');
  return name || '(untitled)';
}

/** The database that holds this data source. */
function databaseIdOf(item: Record<string, unknown>): string | undefined {
  const parent = item.parent as Record<string, unknown> | undefined;
  return typeof parent?.database_id === 'string' ? parent.database_id : undefined;
}

/** The page the database sits on, when the API reports one. */
function pageParentOf(item: Record<string, unknown>): string | undefined {
  const dbParent = item.database_parent as Record<string, unknown> | undefined;
  return typeof dbParent?.page_id === 'string' ? dbParent.page_id : undefined;
}

void main();
