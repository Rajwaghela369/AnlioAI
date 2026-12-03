import type { EntityType, Field, Ontology } from './schema';

export type CompiledOntology = {
  /** Pydantic JSON Schema for POST /api/v1/cognify `graphModel`. */
  graphModel: Record<string, unknown>;
  /** The same map as Turtle, for POST /api/v1/ontologies. */
  ontologyTurtle: string;
  compiledAt: string;
};

type JsonSchema = Record<string, unknown>;

const ROOT_TITLE = 'BusinessGraph';
const BASE_IRI = 'https://anlio.ai/ontology#';

// Cognee's DataPoint already owns these names; our columns must not shadow them.
const RESERVED = new Set([
  'id',
  'name',
  'type',
  'version',
  'metadata',
  'created_at',
  'updated_at',
  'ontology_valid',
  'topological_rank',
  'belongs_to_set',
  'source_pipeline',
  'source_node_set',
]);

/** Approved map → what Cognee needs. Only normal fields go in; personal and sensitive never do. */
export function compileForCognee(o: Ontology): CompiledOntology {
  return {
    graphModel: toGraphModel(o),
    ontologyTurtle: toTurtle(o),
    compiledAt: new Date().toISOString(),
  };
}

function toGraphModel(o: Ontology): JsonSchema {
  const defs = Object.fromEntries(o.types.map((t) => [t.name, toClass(t, o)]));
  const lists = Object.fromEntries(
    o.types.map((t) => [
      `${snake(t.name)}_records`,
      { type: 'array', items: { $ref: `#/$defs/${t.name}` }, default: [] },
    ]),
  );
  return {
    title: ROOT_TITLE,
    description: `${o.business.name}: ${o.business.description}`,
    type: 'object',
    properties: lists,
    $defs: defs,
  };
}

/** One DataPoint class per type: a name, its normal fields, and one edge per outgoing link. */
function toClass(type: EntityType, o: Ontology): JsonSchema {
  const properties: Record<string, JsonSchema> = {
    name: { type: 'string', description: `How this ${type.name} is referred to` },
  };
  for (const field of type.fields.filter((f) => f.privacy === 'normal')) {
    properties[propertyName(field.column, properties)] = {
      ...primitive(field),
      description: field.description ?? field.name,
      default: null,
    };
  }
  for (const relation of o.relations.filter((r) => r.from === type.name)) {
    properties[propertyName(relation.name, properties)] = {
      anyOf: [{ $ref: `#/$defs/${relation.to}` }, { type: 'null' }],
      description: relation.description ?? `${type.name} ${relation.name} ${relation.to}`,
      default: null,
    };
  }
  properties.metadata = {
    type: 'object',
    default: { index_fields: ['name'], identity_fields: ['name'] },
  };
  return {
    title: type.name,
    description: type.role ? `${type.description} (role: ${type.role})` : type.description,
    type: 'object',
    properties,
    required: ['name'],
  };
}

function primitive(field: Field): JsonSchema {
  const nullable = (t: string) => ({ anyOf: [{ type: t }, { type: 'null' }] });
  if (field.type === 'number' || field.type === 'money') return nullable('number');
  if (field.type === 'boolean') return nullable('boolean');
  return nullable('string');
}

function propertyName(raw: string, taken: Record<string, unknown>): string {
  let name = RESERVED.has(raw) ? `record_${raw}` : raw;
  while (name in taken) name = `${name}_2`;
  return name;
}

function toTurtle(o: Ontology): string {
  const lines = [
    `@prefix : <${BASE_IRI}> .`,
    '@prefix owl: <http://www.w3.org/2002/07/owl#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
    '',
    `<${BASE_IRI}> a owl:Ontology ; rdfs:label ${literal(o.business.name)} .`,
    '',
  ];
  for (const type of o.types) {
    lines.push(
      `:${type.name} a owl:Class ;`,
      `  rdfs:label ${literal(type.name)} ;`,
      `  rdfs:comment ${literal(type.description)} .`,
    );
    for (const field of type.fields.filter((f) => f.privacy === 'normal')) {
      lines.push(
        `:${type.name}_${field.column} a owl:DatatypeProperty ;`,
        `  rdfs:label ${literal(field.name)} ;`,
        `  rdfs:domain :${type.name} ;`,
        `  rdfs:range ${xsdType(field)} .`,
      );
    }
    lines.push('');
  }
  for (const r of o.relations) {
    lines.push(
      `:${r.from}_${r.name} a owl:ObjectProperty ;`,
      `  rdfs:label ${literal(r.name.replaceAll('_', ' '))} ;`,
      `  rdfs:domain :${r.from} ;`,
      `  rdfs:range :${r.to} .`,
    );
  }
  return lines.join('\n') + '\n';
}

function xsdType(field: Field): string {
  if (field.type === 'number' || field.type === 'money') return 'xsd:decimal';
  if (field.type === 'boolean') return 'xsd:boolean';
  if (field.type === 'date') return 'xsd:date';
  if (field.type === 'datetime') return 'xsd:dateTime';
  return 'xsd:string';
}

function literal(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
  return `"${escaped}"`;
}

/** VisaCase → visa_case */
function snake(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}
