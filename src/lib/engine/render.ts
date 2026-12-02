import { createHash } from 'node:crypto';
import type { EntityType, Field, Ontology, Relation } from '@/lib/ontology/schema';
import { customerTag } from './dataset';
import type { RecordsByType, Row } from './read';

export type MemoryDocument = {
  recordKey: string;
  nodeSet: string[];
  text: string;
  hash: string;
};

/**
 * Renders each record as a short dated document. Types without a core role
 * (e.g. order items, shipments) are folded into the record they point at.
 */
export function renderDocuments(ontology: Ontology, records: RecordsByType): MemoryDocument[] {
  const ctx = new Context(ontology, records);
  const docs: MemoryDocument[] = [];

  for (const type of ontology.types) {
    if (ctx.parentRelation(type)) continue;
    for (const row of records.get(type.name) ?? []) {
      docs.push(ctx.document(type, row));
    }
  }
  return docs;
}

class Context {
  private types: Map<string, EntityType>;
  private byKey = new Map<string, Map<string, Row>>();
  private children = new Map<string, Map<string, Array<{ type: EntityType; row: Row }>>>();

  constructor(
    private ontology: Ontology,
    records: RecordsByType,
  ) {
    this.types = new Map(ontology.types.map((t) => [t.name, t]));

    for (const type of ontology.types) {
      const rows = records.get(type.name) ?? [];
      this.byKey.set(type.name, new Map(rows.map((r) => [String(r[type.key]), r])));

      const parent = this.parentRelation(type);
      if (!parent) continue;
      const byParent = this.children.get(parent.to) ?? new Map();
      for (const row of rows) {
        const parentKey = String(row[parent.column]);
        byParent.set(parentKey, [...(byParent.get(parentKey) ?? []), { type, row }]);
      }
      this.children.set(parent.to, byParent);
    }
  }

  /** A type without a role is part of the first type it points at. */
  parentRelation(type: EntityType): Relation | undefined {
    if (type.role) return undefined;
    return this.ontology.relations.find((r) => r.from === type.name);
  }

  document(type: EntityType, row: Row): MemoryDocument {
    const customer = this.customerOf(type, row);
    const observed = type.dateColumn ? formatDate(row[type.dateColumn]) : undefined;

    const header = [
      `Source: ${type.table}/${row[type.key]}`,
      observed && `Observed: ${observed}`,
      `Ontology: v${this.ontology.version}`,
      customer && `Customer: ${customer}`,
    ].filter(Boolean);

    const lines = [
      this.label(type, row),
      `${type.name}${type.role ? ` (${type.role})` : ''}: ${type.description}`,
      header.join(' · '),
      ...this.relationLines(type, row),
      ...fieldLines(type, row),
      ...this.childLines(type, row),
    ];

    const text = lines.join('\n');
    return {
      recordKey: `${type.table}:${row[type.key]}`,
      nodeSet: nodeSetFor(type, customer),
      text,
      hash: createHash('sha256').update(text).digest('hex'),
    };
  }

  private label(type: EntityType, row: Row): string {
    return `${type.name} ${row[type.displayKey ?? type.key]}`;
  }

  private target(relation: Relation, row: Row): { type: EntityType; row: Row } | undefined {
    const value = row[relation.column];
    if (value === null || value === undefined) return undefined;
    const type = this.types.get(relation.to)!;
    const target = this.byKey.get(relation.to)?.get(String(value));
    return target ? { type, row: target } : undefined;
  }

  private relationLines(type: EntityType, row: Row, skip?: Relation): string[] {
    return this.ontology.relations
      .filter((r) => r.from === type.name && r !== skip)
      .flatMap((r) => {
        const target = this.target(r, row);
        return target ? [`${r.name}: ${this.label(target.type, target.row)}`] : [];
      });
  }

  private childLines(type: EntityType, row: Row): string[] {
    const children = this.children.get(type.name)?.get(String(row[type.key])) ?? [];
    return children.map(({ type: childType, row: child }) => {
      const parts = [
        ...fieldLines(childType, child),
        ...this.relationLines(childType, child, this.parentRelation(childType)),
      ];
      return `${childType.name}: ${parts.join('; ')}`;
    });
  }

  /** Follows relations (up to 3 hops) to the Customer-role record. */
  private customerOf(type: EntityType, row: Row, depth = 0): string | undefined {
    if (type.role === 'Customer') return String(row[type.displayKey ?? type.key]);
    if (depth >= 3) return undefined;
    for (const relation of this.ontology.relations.filter((r) => r.from === type.name)) {
      const target = this.target(relation, row);
      const found = target && this.customerOf(target.type, target.row, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
}

function nodeSetFor(type: EntityType, customer?: string): string[] {
  if (customer) return ['customers', customerTag(customer)];
  if (type.role === 'Policy') return ['knowledge'];
  return ['organization'];
}

/** Personal fields stay out of the brain; the agent reads them from the source when needed. */
function fieldLines(type: EntityType, row: Row): string[] {
  return type.fields
    .filter((f) => f.privacy === 'normal')
    .flatMap((f) => {
      const value = formatValue(f, row[f.column]);
      return value === undefined ? [] : [`${f.name}: ${value}`];
    });
}

function formatValue(field: Field, value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  switch (field.type) {
    case 'money':
      return `€${Number(value).toFixed(2)}`;
    case 'date':
      return formatDate(value);
    case 'datetime':
      return new Date(value as string).toISOString().slice(0, 16).replace('T', ' ');
    case 'boolean':
      return value ? 'yes' : 'no';
    default:
      return String(value);
  }
}

function formatDate(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
}
