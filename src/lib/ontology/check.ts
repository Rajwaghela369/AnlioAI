import type { Ontology } from './schema';

/** Just the table and column names; a discovered schema or the step-1 draft both fit. */
export type SchemaNames = { tables: { name: string; columns: { name: string }[] }[] };

/** Problems that would stop the engine reading this ontology from this database. */
export function checkOntologyAgainstSchema(ontology: Ontology, schema: SchemaNames): string[] {
  const tables = new Map(schema.tables.map((t) => [t.name, new Set(t.columns.map((c) => c.name))]));
  const types = new Map(ontology.types.map((t) => [t.name, t]));
  const problems: string[] = [];

  for (const type of ontology.types) {
    const columns = tables.get(type.table);
    if (!columns) {
      problems.push(`${type.name}: table "${type.table}" not found or not readable`);
      continue;
    }
    const used = [type.key, type.displayKey, type.dateColumn, ...type.fields.map((f) => f.column)];
    for (const column of used) {
      if (column && !columns.has(column))
        problems.push(`${type.name}: column "${type.table}.${column}" not found`);
    }
  }

  for (const relation of ontology.relations) {
    const from = types.get(relation.from);
    if (from && !tables.get(from.table)?.has(relation.column)) {
      problems.push(
        `Relation ${relation.name}: column "${from.table}.${relation.column}" not found`,
      );
    }
  }

  return problems;
}
