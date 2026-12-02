import { createAgent, toolStrategy } from 'langchain';
import { platformModel, traced } from '@/lib/agents/model';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { briefOutputSchema, type BriefOutput } from './brief-types';

const INSTRUCTIONS = `You help a business owner set up an AI support agent.
From their description, write:
- summary: 2–4 sentences on what the business does, for whom, and how support works.
- rules: every business rule as one plain sentence (approvals, limits, who handles what, deadlines).
  Use only rules the owner states or clearly implies; never invent amounts or deadlines.
- pack: how the support agent should talk. tone, greeting (may use {first_name}), languages,
  maySay (topics it can answer itself) and mustNotSay (promises or advice it must never give).
Write in the owner's language. Be concise. If something is not described, keep it short and generic.`;

let agent: ReturnType<typeof buildAgent> | undefined;

function buildAgent() {
  return createAgent({
    model: platformModel(),
    tools: [],
    systemPrompt: INSTRUCTIONS,
    // On a malformed answer the model is told what was wrong and tries again.
    responseFormat: toolStrategy(briefOutputSchema, { handleError: true }),
  });
}

export async function runBriefAgent(
  workspaceId: string,
  text: string,
  tableNames: string[],
): Promise<BriefOutput> {
  agent ??= buildAgent();
  const input = [
    tableNames.length ? `Their database has these tables: ${tableNames.join(', ')}.` : '',
    'Business description:',
    text,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const result = await agent.invoke(
      { messages: [{ role: 'user', content: input }] },
      { ...traced('brief-draft', workspaceId), recursionLimit: 6 },
    );
    return briefOutputSchema.parse(result.structuredResponse);
  } catch (error) {
    logger.error('onboarding.brief_draft_failed', {
      workspace_id: workspaceId,
      error: (error as Error).name,
    });
    throw new HttpError(502, 'The AI could not draft this right now. Please try again.');
  }
}
