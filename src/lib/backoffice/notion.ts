import type { Client } from '@notionhq/client';
import { collectAll, notionCall } from '@/lib/notion/client';
import { logger } from '@/lib/logging/logger';
import type { DatabaseInfo, DbMapping } from '@/lib/onboarding/back-office-types';
import {
  COMPATIBLE,
  CONTRACT,
  contractFields,
  STATUSES,
  type ContractField,
  type ContractKey,
} from './contract';

const MAX_TEXT = 2000;

export const text = (content: string) => [
  { type: 'text' as const, text: { content: content.slice(0, MAX_TEXT) } },
];

type RawProperty = {
  type: string;
  select?: { options: { name: string }[] };
  status?: { options: { name: string }[] };
  multi_select?: { options: { name: string }[] };
};

/** The databases directly inside the shared page, with field names and options (never rows). */
export async function discoverDatabases(notion: Client, pageId: string): Promise<DatabaseInfo[]> {
  const blocks = await collectAll('backoffice.children', (cursor) =>
    notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 }),
  );
  const ids = blocks
    .map((b) => b as { id: string; type?: string; in_trash?: boolean })
    .filter((b) => b.type === 'child_database' && !b.in_trash)
    .map((b) => b.id);

  const found: DatabaseInfo[] = [];
  for (const id of ids) {
    try {
      found.push(await describeDatabase(notion, id));
    } catch (error) {
      // Linked views of other databases cannot be read through the API; skip them.
      logger.warn('backoffice.database_unreadable', { error: (error as Error).name });
    }
  }
  return found;
}

export async function describeDatabase(notion: Client, databaseId: string): Promise<DatabaseInfo> {
  const db = (await notionCall('backoffice.db', () =>
    notion.databases.retrieve({ database_id: databaseId }),
  )) as {
    id: string;
    url?: string;
    title?: { plain_text: string }[];
    data_sources?: { id: string }[];
  };
  const dataSourceId = db.data_sources?.[0]?.id;
  if (!dataSourceId) throw new Error('Database has no data source');
  const ds = (await notionCall('backoffice.ds', () =>
    notion.dataSources.retrieve({ data_source_id: dataSourceId }),
  )) as { properties: Record<string, RawProperty> };

  return {
    id: db.id,
    dataSourceId,
    title:
      db.title
        ?.map((t) => t.plain_text)
        .join('')
        .trim() || 'Untitled database',
    url: db.url ?? '',
    fields: Object.entries(ds.properties).map(([name, p]) => ({
      name,
      type: p.type,
      options: optionsOf(p),
    })),
  };
}

function optionsOf(p: RawProperty): string[] | undefined {
  const list = p.select?.options ?? p.status?.options ?? p.multi_select?.options;
  return list?.map((o) => o.name);
}

/** The Notion property definition we use when we create a contract field. */
export function propertyFor(field: ContractField): Record<string, unknown> {
  const type = COMPATIBLE[field.kind][0];
  const options = field.options?.map((name) => ({ name }));
  if (type === 'select') return { select: { options: options ?? [] } };
  if (type === 'multi_select') return { multi_select: { options: options ?? [] } };
  if (type === 'number') return { number: { format: 'euro' } };
  return { [type]: {} };
}

/** Creates one contract database under the page; our field names, our status values. */
export async function createContractDatabase(
  notion: Client,
  pageId: string,
  key: ContractKey,
): Promise<DbMapping> {
  const spec = CONTRACT[key];
  const fields = contractFields(key);
  const properties = Object.fromEntries(fields.map(([, f]) => [f.label, propertyFor(f)]));

  const db = (await notionCall(`backoffice.create.${key}`, () =>
    notion.databases.create({
      parent: { type: 'page_id', page_id: pageId },
      title: text(spec.title),
      initial_data_source: { properties: properties as never },
    }),
  )) as { id: string; url?: string; data_sources?: { id: string }[] };
  const dataSourceId = db.data_sources?.[0]?.id;
  if (!dataSourceId) throw new Error('Notion created the database but returned no data source');

  const hasStatus = fields.some(([, f]) => f.kind === 'status');
  return {
    databaseId: db.id,
    dataSourceId,
    title: spec.title,
    url: db.url ?? '',
    created: true,
    fields: Object.fromEntries(
      fields.map(([k, f]) => [k, { name: f.label, type: COMPATIBLE[f.kind][0] }]),
    ),
    statuses: hasStatus ? Object.fromEntries(STATUSES.map((s) => [s, s])) : {},
  };
}

export async function createReportsPage(notion: Client, pageId: string) {
  const page = (await notionCall('backoffice.reports', () =>
    notion.pages.create({
      parent: { type: 'page_id', page_id: pageId },
      properties: { title: { title: text('Reports') } },
      children: [
        {
          type: 'paragraph',
          paragraph: { rich_text: text('Anlio writes briefs and reports for your team here.') },
        },
      ],
    }),
  )) as { id: string; url?: string };
  return { id: page.id, url: page.url ?? '' };
}

/** Our values (keyed by contract field) → Notion properties of their database. */
export function toProperties(m: DbMapping, values: Record<string, unknown>) {
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = m.fields[key];
    const empty = value == null || value === '' || (Array.isArray(value) && value.length === 0);
    if (!field || empty) continue;
    props[field.name] = valueFor(field.type, value);
  }
  return props;
}

function valueFor(type: string, value: unknown): unknown {
  const list = Array.isArray(value) ? value.map(String) : [String(value)];
  const one = list.join(', ');
  if (type === 'title') return { title: text(one) };
  if (type === 'rich_text') return { rich_text: text(one) };
  if (type === 'select') return { select: { name: one.replace(/,/g, ' ').slice(0, 100) } };
  if (type === 'status') return { status: { name: one } };
  if (type === 'multi_select') return { multi_select: list.map((name) => ({ name })) };
  if (type === 'number') return { number: Number(value) };
  if (type === 'email') return { email: one };
  if (type === 'url') return { url: one };
  if (type === 'date') return { date: { start: one } };
  if (type === 'checkbox') return { checkbox: Boolean(value) };
  throw new Error(`Cannot write to a Notion ${type} property`);
}

/** Reads a plain string from one property of a page. */
export function readProperty(page: unknown, name: string | undefined): string | null {
  if (!name) return null;
  const prop = (page as { properties?: Record<string, Record<string, unknown>> }).properties?.[
    name
  ];
  if (!prop) return null;
  const type = prop.type as string;
  const value = prop[type] as unknown;
  if (Array.isArray(value)) {
    return (value as { plain_text?: string; name?: string }[])
      .map((v) => v.plain_text ?? v.name ?? '')
      .join(type === 'multi_select' ? ', ' : '');
  }
  if (value && typeof value === 'object') return (value as { name?: string }).name ?? null;
  return value == null ? null : String(value);
}

/** Moves a page or database we created to Notion's trash; already gone is fine. */
export async function trash(notion: Client, kind: 'page' | 'database', id: string) {
  try {
    await notionCall<unknown>(`backoffice.trash.${kind}`, () =>
      kind === 'page'
        ? notion.pages.update({ page_id: id, in_trash: true })
        : notion.databases.update({ database_id: id, in_trash: true }),
    );
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'object_not_found' || code === 'validation_error') return;
    throw error;
  }
}
