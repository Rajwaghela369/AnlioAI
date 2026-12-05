import type { PoolClient } from 'pg';

import { withReadOnlyClient } from '@/lib/supabase/client';

export type DiscoveredSchema = {
  schema: string;
  tables: Array<{
    name: string;
    comment: string | null;
    rowEstimate: number;
    primaryKey: string[];
    columns: Array<{
      name: string;
      dataType: string;
      nullable: boolean;
      comment: string | null;
      isUnique: boolean;
      enumValues?: string[];
    }>;
    foreignKeys: Array<{
      column: string;
      referencesTable: string;
      referencesColumn: string;
    }>;
    samples: Record<string, unknown>[];
  }>;
};

type TableRow = { oid: string; name: string; comment: string | null; reltuples: number };
type ColumnRow = {
  name: string;
  dataType: string;
  nullable: boolean;
  comment: string | null;
  isUnique: boolean;
  enumValues: string[] | null;
};
type KeyRow = { column: string };
type ForeignKeyRow = { column: string; referencesTable: string; referencesColumn: string };
type ConstraintRow = { definition: string };

const PERSONAL_COLUMN = /email|phone|iban|password|token|birth|address|ssn|tax/i;

export async function discoverSchema(
  dbUrl: string,
  opts: { schema?: string; sampleRows?: number } = {},
): Promise<DiscoveredSchema> {
  const schema = opts.schema ?? 'public';
  const sampleRows = Math.max(0, Math.floor(opts.sampleRows ?? 3));

  return withReadOnlyClient(dbUrl, async (client) => {
    const tableResult = await client.query<TableRow>(
      `select c.oid::text as oid, c.relname as name,
              obj_description(c.oid, 'pg_class') as comment,
              c.reltuples::float8 as reltuples
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1
          and c.relkind = 'r'
          and has_table_privilege(current_user, c.oid, 'SELECT')
        order by c.relname`,
      [schema],
    );

    const tables = [];
    for (const table of tableResult.rows) {
      // One connection runs one query at a time.
      const columns = await columnsFor(client, schema, table.oid);
      const primaryKey = await primaryKeyFor(client, table.oid);
      const foreignKeys = await foreignKeysFor(client, table.oid);
      const constraints = await constraintsFor(client, table.oid);
      const rowEstimate = await estimateRows(client, schema, table.name, table.reltuples);

      const enumValues = enumValuesFromConstraints(constraints.rows);
      const enrichedColumns = columns.rows.map((column) => ({
        name: column.name,
        dataType: column.dataType,
        nullable: column.nullable,
        comment: column.comment,
        isUnique: column.isUnique,
        ...(column.enumValues?.length
          ? { enumValues: column.enumValues }
          : enumValues.get(column.name)
            ? { enumValues: enumValues.get(column.name) }
            : {}),
      }));

      tables.push({
        name: table.name,
        comment: table.comment,
        rowEstimate,
        primaryKey: primaryKey.rows.map((row) => row.column),
        columns: enrichedColumns,
        foreignKeys: foreignKeys.rows,
        samples: await samplesFor(client, schema, table.name, columns.rows, sampleRows),
      });
    }

    return { schema, tables };
  });
}

async function columnsFor(client: PoolClient, schema: string, oid: string) {
  return client.query<ColumnRow>(
    `select ic.column_name as name,
            ic.data_type as "dataType",
            (ic.is_nullable = 'YES') as nullable,
            col_description($1::oid, a.attnum) as comment,
            exists (
              select 1 from pg_index i
               where i.indrelid = $1::oid
                 and i.indisunique
                 and a.attnum = any(i.indkey)
            ) as "isUnique",
            (select array_agg(e.enumlabel order by e.enumsortorder)
               from pg_enum e where e.enumtypid = a.atttypid) as "enumValues"
       from information_schema.columns ic
       join pg_attribute a on a.attrelid = $1::oid and a.attname = ic.column_name
      where ic.table_schema = $2
        and ic.table_name = (select relname from pg_class where oid = $1::oid)
      order by ic.ordinal_position`,
    [oid, schema],
  );
}

async function primaryKeyFor(client: PoolClient, oid: string) {
  return client.query<KeyRow>(
    `select a.attname as column
       from pg_constraint con
       cross join unnest(con.conkey) with ordinality as key(attnum, position)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = key.attnum
      where con.conrelid = $1::oid and con.contype = 'p'
      order by key.position`,
    [oid],
  );
}

async function foreignKeysFor(client: PoolClient, oid: string) {
  return client.query<ForeignKeyRow>(
    `select source.attname as column,
            target.relname as "referencesTable",
            target_column.attname as "referencesColumn"
       from pg_constraint con
       cross join unnest(con.conkey, con.confkey) with ordinality as key(source_attnum, target_attnum, position)
       join pg_attribute source on source.attrelid = con.conrelid and source.attnum = key.source_attnum
       join pg_class target on target.oid = con.confrelid
       join pg_attribute target_column on target_column.attrelid = con.confrelid and target_column.attnum = key.target_attnum
      where con.conrelid = $1::oid and con.contype = 'f'
      order by con.oid, key.position`,
    [oid],
  );
}

async function constraintsFor(client: PoolClient, oid: string) {
  return client.query<ConstraintRow>(
    `select pg_get_constraintdef(oid) as definition
       from pg_constraint
      where conrelid = $1::oid and contype = 'c'`,
    [oid],
  );
}

async function estimateRows(client: PoolClient, schema: string, table: string, reltuples: number) {
  if (reltuples >= 0) return Math.round(reltuples);
  const result = await client.query<{ count: string }>(
    `select count(*)::text as count from ${quoteIdentifier(schema)}.${quoteIdentifier(table)}`,
  );
  return Number(result.rows[0].count);
}

async function samplesFor(
  client: PoolClient,
  schema: string,
  table: string,
  columns: ColumnRow[],
  limit: number,
): Promise<Record<string, unknown>[]> {
  const result = await client.query<Record<string, unknown>>(
    `select * from ${quoteIdentifier(schema)}.${quoteIdentifier(table)} limit $1`,
    [limit],
  );
  return result.rows.map((row) =>
    Object.fromEntries(
      columns.map((column) => [
        column.name,
        PERSONAL_COLUMN.test(column.name) ? '•••' : row[column.name],
      ]),
    ),
  );
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function enumValuesFromConstraints(rows: ConstraintRow[]): Map<string, string[]> {
  const values = new Map<string, string[]>();
  for (const { definition } of rows) {
    const match = definition.match(
      /CHECK \(\(?\s*([\w"]+)\s+(?:IN\s*\(([^)]*)\)|= ANY \(ARRAY\[([^\]]*)\]\))/i,
    );
    if (!match) continue;
    const column = match[1].replaceAll('"', '');
    const rawValues = match[2] ?? match[3] ?? '';
    const parsed = [...rawValues.matchAll(/'((?:''|[^'])*)'/g)].map((value) =>
      value[1].replaceAll("''", "'"),
    );
    if (parsed.length > 0) values.set(column, parsed);
  }
  return values;
}
