import { structuredAgent } from '@/lib/agents/structured';
import { logger } from '@/lib/logging/logger';
import { briefOutputSchema, type BriefOutput } from './brief-types';

const INSTRUCTIONS = `You help a business owner set up an AI support agent.
From their description, write:
- summary: 2–4 sentences on what the business does, for whom, and how support works.
- rules: every business rule as one plain sentence (approvals, limits, who handles what, deadlines).
  Use only rules the owner states or clearly implies; never invent amounts or deadlines.
- pack: how the support agent should talk. tone, greeting (may use {first_name}), languages,
  maySay (topics it can answer itself) and mustNotSay (promises or advice it must never give).
Write everything in the language the description itself is written in, even when the business
answers customers in other languages. Be concise. If something is not described, keep it short and generic.
The table names only tell you what data exists; never write rules about tables or databases.`;

let run: ReturnType<typeof structuredAgent<typeof briefOutputSchema>> | undefined;

export async function runBriefAgent(
  workspaceId: string,
  text: string,
  tableNames: string[],
): Promise<BriefOutput> {
  run ??= structuredAgent({ name: 'brief', instructions: INSTRUCTIONS, schema: briefOutputSchema });
  const input = [
    tableNames.length ? `Their database has these tables: ${tableNames.join(', ')}.` : '',
    'Business description:',
    text,
    'Write your whole answer in the language this description is written in.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const output = await run(workspaceId, input, { tables: tableNames.length });
  logger.info('brief.draft_counts', {
    workspace_id: workspaceId,
    rules: output.rules.length,
    languages: output.pack.languages.length,
    may_say: output.pack.maySay.length,
    must_not_say: output.pack.mustNotSay.length,
  });
  return output;
}
