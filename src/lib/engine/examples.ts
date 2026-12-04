import type { EntityType, Ontology } from '@/lib/ontology/schema';
import type { RecordsByType } from './read';

/** Questions about records that are really in the brain, so it can answer them. */
export function exampleQuestions(ontology: Ontology, sample: RecordsByType): string[] {
  const label = (type: EntityType) =>
    type.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const idOf = (type: EntityType) => {
    const row = sample.get(type.name)?.[0];
    const value = row?.[type.displayKey ?? type.key];
    return value == null ? undefined : String(value);
  };
  const questions: string[] = [];
  const customer = ontology.types.find((t) => t.role === 'Customer');
  const customerId = customer && idOf(customer);

  if (customer && customerId) {
    questions.push(`What do you know about ${label(customer)} ${customerId}?`);
    for (const r of ontology.relations.filter((r) => r.from === customer.name)) {
      const target = ontology.types.find((t) => t.name === r.to);
      if (target)
        questions.push(`Which ${label(target)} does ${label(customer)} ${customerId} have?`);
    }
  }
  for (const type of ontology.types.filter((t) => t.role === 'Subject')) {
    const id = type.displayKey ? idOf(type) : undefined;
    const hasStatus = type.fields.some((f) => f.column === 'status');
    if (id && hasStatus) questions.push(`What is the status of ${label(type)} ${id}?`);
    else if (customerId)
      questions.push(`Which ${label(type)}s does ${label(customer!)} ${customerId} have?`);
  }
  return [...new Set(questions)].slice(0, 5);
}
