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
