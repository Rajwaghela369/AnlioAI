import type { OntologySuggestion } from './draft-agent';
import type { Ontology } from './schema';

const TYPE_NAME = /^[A-Z][A-Za-z0-9]*$/;
const RELATION_NAME = /^[a-z][a-z_]*$/;

/**
 * Takes only names, roles and descriptions from the AI, and only for tables that exist.
 * Columns, keys and privacy always come from the skeleton.
 */
export function mergeSuggestion(skeleton: Ontology, suggestion: OntologySuggestion): Ontology {
  const byTable = new Map(suggestion.types.map((t) => [t.table, t]));
  const usedNames = new Set<string>();
  const renamed = new Map<string, string>();

  const types = skeleton.types.map((type) => {
    const hint = byTable.get(type.table);
    const candidate = hint?.name.replace(/\s+/g, '') ?? '';
    const name = TYPE_NAME.test(candidate) && !usedNames.has(candidate) ? candidate : type.name;
    usedNames.add(name);
    renamed.set(type.name, name);
    return {
      ...type,
      name,
      role: hint?.role ?? undefined,
      description: hint?.description.trim() || type.description,
    };
  });

  const relations = skeleton.relations.map((relation) => {
    const fromTable = skeleton.types.find((t) => t.name === relation.from)?.table;
    const hint = suggestion.relations.find(
      (r) => r.fromTable === fromTable && r.column === relation.column,
    );
    const name = hint && RELATION_NAME.test(hint.name) ? hint.name : relation.name;
    return {
      ...relation,
      name,
      from: renamed.get(relation.from) ?? relation.from,
      to: renamed.get(relation.to) ?? relation.to,
      description: hint?.description.trim() || relation.description,
    };
  });

  return {
    ...skeleton,
    business: {
      ...skeleton.business,
      name: suggestion.business.name.trim() || skeleton.business.name,
      description: suggestion.business.description.trim() || skeleton.business.description,
    },
    types,
    relations,
  };
}
