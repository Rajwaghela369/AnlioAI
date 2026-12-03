import { z } from 'zod';
import { structuredAgent } from '@/lib/agents/structured';
import type { DatabaseInfo, MappingChoices } from '@/lib/onboarding/back-office-types';
import { CONTRACT, CONTRACT_KEYS, contractFields, STATUSES } from './contract';
import { cleanChoices } from './mapping';

const INSTRUCTIONS = `You match a business's existing Notion databases to the four parts of a support back office.
For each part pick the one database that clearly serves that purpose, or null when none does (we then create ours).
Never pick the same database for two parts. For a picked database, map each of our fields to one of
their field names when it clearly holds the same thing (respect the allowed types), else null.
For the Requests status field, map each of our status values to the option that means the same
(e.g. Closed or Resolved → Done, Open → New, Waiting on customer → Waiting), else null.
Use their names exactly as given. When unsure, choose null: the owner checks every pick.`;

const schema = z.object({
  parts: z.array(
    z.object({
      part: z.enum(CONTRACT_KEYS as [string, ...string[]]),
      databaseId: z.string().nullable(),
      fields: z.array(z.object({ field: z.string(), theirs: z.string().nullable() })),
      statuses: z.array(z.object({ status: z.string(), theirs: z.string().nullable() })),
    }),
  ),
});

let run: ReturnType<typeof structuredAgent<typeof schema>> | undefined;

/** One small AI call; it sees database titles, field names and option names, never rows. */
export async function suggestMapping(
  workspaceId: string,
  databases: DatabaseInfo[],
): Promise<MappingChoices> {
  run ??= structuredAgent({ name: 'backoffice_mapping', instructions: INSTRUCTIONS, schema });
  const output = await run(workspaceId, describe(databases), { databases: databases.length });

  const raw = {} as MappingChoices;
  for (const key of CONTRACT_KEYS) {
    const part = output.parts.find((p) => p.part === key);
    raw[key] = {
      databaseId: part?.databaseId ?? null,
      fields: Object.fromEntries((part?.fields ?? []).map((f) => [f.field, f.theirs])),
      statuses: Object.fromEntries((part?.statuses ?? []).map((s) => [s.status, s.theirs])),
    };
  }
  return cleanChoices(raw, databases);
}

function describe(databases: DatabaseInfo[]): string {
  const ours = CONTRACT_KEYS.map((key) => {
    const fields = contractFields(key).map(([k, f]) => `${k} (${f.label}, ${f.kind})`);
    const extra = key === 'requests' ? `\n  status values: ${STATUSES.join(', ')}` : '';
    return `- ${key}: ${CONTRACT[key].title}. ${CONTRACT[key].purpose}\n  fields: ${fields.join('; ')}${extra}`;
  });
  const theirs = databases.map((d) => {
    const fields = d.fields.map(
      (f) => `${f.name} [${f.type}]${f.options ? ` options: ${f.options.join(' | ')}` : ''}`,
    );
    return `- id ${d.id}: "${d.title}"\n  ${fields.join('\n  ')}`;
  });
  return [
    'Our parts:',
    ...ours,
    '',
    'Allowed types per kind: title→title; text→rich_text|select; choice→select|status|rich_text;',
    'choices→multi_select|rich_text; status→select|status; number→number; email→email|rich_text;',
    'url→url|rich_text; date→date; checkbox→checkbox.',
    '',
    'Their databases:',
    ...theirs,
  ].join('\n');
}
