import { z } from 'zod';
import { structuredAgent } from '@/lib/agents/structured';
import { CORE_ROLES, type Ontology } from './schema';

const suggestionSchema = z.object({
  business: z.object({
    name: z.string().min(1).max(80),
    description: z.string().min(1).max(400),
  }),
  types: z.array(
    z.object({
      table: z.string().describe('The table this type was built from, unchanged'),
      name: z.string().describe('PascalCase, singular, in the business own words'),
      role: z.enum(CORE_ROLES).nullable().describe('Generic role, or null if none fits'),
      description: z.string().max(200).describe('One sentence, for a non-technical owner'),
    }),
  ),
  relations: z.array(
    z.object({
      fromTable: z.string(),
      column: z.string().describe('The link column, unchanged'),
      name: z.string().describe('snake_case, reads as "<from> <name> <to>", e.g. belongs_to'),
      description: z.string().max(200),
    }),
  ),
});
export type OntologySuggestion = z.infer<typeof suggestionSchema>;

const INSTRUCTIONS = `You help a business owner turn their database into a map of their business
for an AI support agent. You get the types we found (one per table, with fields and links) and the
owner's own description. For every type and every link, suggest:
- name: a clear singular PascalCase name the owner would use (keep it if it is already good).
- role: exactly one type is the Customer (the person who contacts support). At least one type is a
  Subject (what customers ask about most, e.g. an order, an application, a booking). Other roles:
  Product, Staff, Appointment, Document, Payment, Policy (rules, FAQ, knowledge), Ticket.
  Use null when none fits. Never give two types the Customer role.
- description: one plain sentence.
- for links: a short snake_case name and one sentence.
Also give the business a name and a 1–2 sentence description, taken from the owner's text.
Never add, remove or rename tables or columns; only describe what is there. Write in English.`;

let run: ReturnType<typeof structuredAgent<typeof suggestionSchema>> | undefined;

export async function suggestOntology(
  workspaceId: string,
  skeleton: Ontology,
  brief: { summary: string; rules: string[] } | null,
): Promise<OntologySuggestion> {
  run ??= structuredAgent({
    name: 'ontology',
    instructions: INSTRUCTIONS,
    schema: suggestionSchema,
  });
  const types = skeleton.types.map((t) => {
    const links = skeleton.relations
      .filter((r) => r.from === t.name)
      .map((r) => `${r.column} → ${r.to}`);
    const fields = t.fields.map((f) => f.column).join(', ');
    return `- ${t.name} (table ${t.table}): fields ${fields}${links.length ? `; links ${links.join(', ')}` : ''}`;
  });
  const input = [
    'Types found in the database:',
    ...types,
    brief
      ? `Owner's description:\n${brief.summary}\nRules:\n${brief.rules.map((r) => `- ${r}`).join('\n')}`
      : 'The owner has not described the business.',
  ].join('\n');
  return run(workspaceId, input, {
    types: skeleton.types.length,
    relations: skeleton.relations.length,
  });
}
