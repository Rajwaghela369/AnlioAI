import { MAX_TYPES } from '@/lib/onboarding/ontology-types';
import type { ColumnFlag } from '@/lib/onboarding/supabase-types';
import type { DiscoveredSchema } from '@/lib/supabase/discovery';
import { checkOntologyAgainstSchema } from './check';
import { ontologySchema, type Ontology } from './schema';

const FRIENDLY: Record<string, string> = {
  'Some type must have the Customer role':
    'No type is marked as the customer. Which type is the person who contacts your support?',
  'Some type must have the Subject role':
    'No type is marked as a subject. What do customers ask about most (an order, an application…)?',
  'Only one type can have the Customer role': 'Only one type can be the customer.',
  'Type names must be unique': 'Two types have the same name.',
};

/** Every problem in plain words; an empty list means the map can be used. */
export function validateOntology(
  ontology: Ontology,
  schema: DiscoveredSchema,
  flags: Record<string, ColumnFlag>,
): string[] {
  const issues: string[] = [];
  const parsed = ontologySchema.safeParse(ontology);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) issues.push(FRIENDLY[issue.message] ?? issue.message);
  }
  issues.push(...checkOntologyAgainstSchema(ontology, schema));

  if (ontology.types.length > MAX_TYPES) {
    issues.push(
      `The map has ${ontology.types.length} types; keep it to ${MAX_TYPES} or fewer by removing ones support never needs.`,
    );
  }
  for (const type of ontology.types) {
    for (const field of type.fields) {
      if (flags[`${type.table}.${field.column}`] === 'sensitive' && field.privacy !== 'sensitive') {
        issues.push(
          `${type.name}: "${field.name}" was marked sensitive in step 1 and must stay sensitive.`,
        );
      }
    }
  }
  return [...new Set(issues)];
}
