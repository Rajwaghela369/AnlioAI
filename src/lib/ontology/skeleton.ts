import type { ColumnFlag } from '@/lib/onboarding/supabase-types';
import type { DiscoveredSchema } from '@/lib/supabase/discovery';
import type { EntityType, Field, Ontology, Relation } from './schema';

type Table = DiscoveredSchema['tables'][number];
type Column = Table['columns'][number];

/** The structural part of an ontology, straight from the database: no AI involved. */
export function buildSkeleton(
  schema: DiscoveredSchema,
  flags: Record<string, ColumnFlag>,
): Ontology {
  const types = schema.tables.map((table) => toType(table, flags));
  const relations = schema.tables.flatMap((table) =>
    table.foreignKeys.map((fk): Relation => ({
      name: relationName(fk.column, fk.referencesTable),
      from: typeName(table.name),
      to: typeName(fk.referencesTable),
      column: fk.column,
    })),
  );
  return {
    version: 1,
    business: { name: 'My business', description: 'Not described yet.', language: 'en' },
    types,
    relations: relations.filter((r) => types.some((t) => t.name === r.to)),
  };
}

function toType(table: Table, flags: Record<string, ColumnFlag>): EntityType {
  const key = table.primaryKey[0] ?? 'id';
  const foreignKeys = new Set(table.foreignKeys.map((fk) => fk.column));
  const fields = table.columns
    .filter((c) => c.name !== key && !foreignKeys.has(c.name))
    .map((c): Field => ({
      name: label(c.name),
      column: c.name,
      type: fieldType(c),
      privacy: flags[`${table.name}.${c.name}`] ?? 'normal',
    }));
  return {
    name: typeName(table.name),
    description: table.comment ?? `Records from the ${table.name} table.`,
    table: table.name,
    key,
    displayKey: displayKey(table, key, flags),
    dateColumn: dateColumn(table),
    // The schema needs at least one field; fall back to the key for link-only tables.
    fields:
      fields.length > 0
        ? fields
        : [{ name: label(key), column: key, type: 'text', privacy: 'normal' }],
  };
}

/** visa_cases → VisaCase, faq → Faq, categories → Category */
export function typeName(table: string): string {
  const words = table.split('_').filter(Boolean);
  const last = singular(words.pop() ?? table);
  return [...words, last].map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join('');
}

function singular(word: string): string {
  if (/ies$/.test(word)) return word.slice(0, -3) + 'y';
  if (/(ss|us|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** student_id → student; counsellor_id → counsellor (falls back to the target table). */
function relationName(column: string, target: string): string {
  const base = column.replace(/_id$/, '') || singular(target);
  return base.replace(/[^a-z_]/g, '').replace(/^_+/, '') || 'related_to';
}

/** date_of_birth → Date of birth */
function label(column: string): string {
  const text = column.replace(/_/g, ' ').trim();
  return text[0]!.toUpperCase() + text.slice(1);
}

function fieldType(column: Column): Field['type'] {
  const type = column.dataType.toLowerCase();
  if (column.enumValues?.length) return 'enum';
  if (type === 'boolean') return 'boolean';
  if (type === 'date') return 'date';
  if (type.startsWith('timestamp')) return 'datetime';
  if (/numeric|decimal|money/.test(type)) {
    return /price|amount|total|cost|fee|eur|usd|paid/.test(column.name) ? 'money' : 'number';
  }
  if (/int|real|double|float/.test(type)) return 'number';
  return 'text';
}

/** A human-facing ID such as student_code or order_number; never a personal or enum column. */
function displayKey(
  table: Table,
  key: string,
  flags: Record<string, ColumnFlag>,
): string | undefined {
  const unique = table.columns.filter(
    (c) =>
      c.isUnique &&
      c.name !== key &&
      c.dataType === 'text' &&
      !c.enumValues?.length &&
      (flags[`${table.name}.${c.name}`] ?? 'normal') === 'normal',
  );
  return (
    unique.find((c) => /(^|_)(code|number|ref|reference)$/.test(c.name))?.name ?? unique[0]?.name
  );
}

function dateColumn(table: Table): string | undefined {
  const dates = table.columns.filter((c) => /^(date|timestamp)/.test(c.dataType));
  return (
    dates.find((c) => c.name === 'created_at')?.name ??
    dates.find((c) => /_at$/.test(c.name))?.name ??
    dates[0]?.name
  );
}
