import { types, type PoolClient } from 'pg';
import type { EntityType, Ontology } from '@/lib/ontology/schema';

export type Row = Record<string, unknown>;
export type RecordsByType = Map<string, Row[]>;

// Keep `date` columns as text so they don't shift with the local timezone.
const DATE_OID = 1082;
const parsers = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === DATE_OID
      ? (v: string) => v
      : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
};

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

/** Only the columns the ontology names; sensitive fields are never read. */
export function columnsFor(type: EntityType, ontology: Ontology): string[] {
  const relationColumns = ontology.relations
    .filter((r) => r.from === type.name)
    .map((r) => r.column);
  const fieldColumns = type.fields.filter((f) => f.privacy !== 'sensitive').map((f) => f.column);
  const all = [type.key, type.displayKey, type.dateColumn, ...fieldColumns, ...relationColumns];
  return [...new Set(all.filter((c): c is string => Boolean(c)))];
}

export async function readRecords(client: PoolClient, ontology: Ontology): Promise<RecordsByType> {
  const records: RecordsByType = new Map();
  for (const type of ontology.types) {
    const columns = columnsFor(type, ontology).map(quote).join(', ');
    const { rows } = await client.query<Row>({
      text: `select ${columns} from public.${quote(type.table)} order by ${quote(type.key)}`,
      types: parsers,
    });
    records.set(type.name, rows);
  }
  return records;
}

/**
 * A small, connected sample for a preview: a few customers, their own records,
 * the records they point to, and a few rows of everything else.
 */
export async function readSample(
  client: PoolClient,
  ontology: Ontology,
  options: { customers: number; perType: number },
): Promise<RecordsByType> {
  const records: RecordsByType = new Map();
  const customer = ontology.types.find((t) => t.role === 'Customer');
  const select = async (type: EntityType, where = '', values: unknown[] = []) => {
    const columns = columnsFor(type, ontology).map(quote).join(', ');
    const { rows } = await client.query<Row>({
      text: `select ${columns} from public.${quote(type.table)} ${where} order by ${quote(type.key)} limit ${options.perType}`,
      values,
      types: parsers,
    });
    return rows;
  };

  const customers = customer
    ? (
        await client.query<Row>({
          text: `select ${columnsFor(customer, ontology).map(quote).join(', ')} from public.${quote(customer.table)} order by ${quote(customer.key)} limit ${options.customers}`,
          types: parsers,
        })
      ).rows
    : [];
  if (customer) records.set(customer.name, customers);

  for (const type of ontology.types) {
    if (type === customer) continue;
    const toCustomer = ontology.relations.find(
      (r) => r.from === type.name && r.to === customer?.name,
    );
    const fromCustomer = ontology.relations.find(
      (r) => r.from === customer?.name && r.to === type.name,
    );

    if (customer && toCustomer) {
      const ids = customers.map((row) => row[customer.key]);
      records.set(
        type.name,
        await select(type, `where ${quote(toCustomer.column)} = any($1)`, [ids]),
      );
    } else if (fromCustomer) {
      const ids = customers.map((row) => row[fromCustomer.column]).filter((id) => id != null);
      records.set(type.name, await select(type, `where ${quote(type.key)} = any($1)`, [ids]));
    } else {
      records.set(type.name, await select(type));
    }
  }
  return records;
}
