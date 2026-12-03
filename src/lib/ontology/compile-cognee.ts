import type { Field, Ontology } from './schema';

export type CompiledOntology = {
  /** Cognify `customPrompt`: our types and links. (Cognee Cloud refuses custom graph models.) */
  extractionPrompt: string;
  /** The same map as Turtle, for POST /api/v1/ontologies. */
  ontologyTurtle: string;
  compiledAt: string;
};

const BASE_IRI = 'https://anlio.ai/ontology#';

/** Approved map → what Cognee needs. Only normal fields go in; personal and sensitive never do. */
export function compileForCognee(o: Ontology): CompiledOntology {
  return {
    extractionPrompt: toExtractionPrompt(o),
    ontologyTurtle: toTurtle(o),
    compiledAt: new Date().toISOString(),
  };
}

/** Pins extraction to the owner's map; names and codes only, never field values. */
function toExtractionPrompt(o: Ontology): string {
  const types = o.types.map((t) => {
    const id = t.displayKey ? ` Name each one by its ${t.displayKey.replaceAll('_', ' ')}.` : '';
    return `- ${t.name}: ${t.description}${id}`;
  });
  const links = o.relations.map((r) => `- ${r.from} ${r.name} ${r.to}`);
  return [
    `These documents are records from ${o.business.name}. ${o.business.description}`,
    'Extract entities of these types only:',
    ...types,
    'Connect them only with these relationships:',
    ...links,
    'Use record codes (such as the codes in the documents) as entity names, and keep dates and statuses as properties.',
  ].join('\n');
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
