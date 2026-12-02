import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { createAgent, toolStrategy } from 'langchain';
import { isBusyError, isQuotaError, platformModel, traced } from '@/lib/agents/model';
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
Write everything in the language the description itself is written in, even when the business
answers customers in other languages. Be concise. If something is not described, keep it short and generic.
The table names only tell you what data exists; never write rules about tables or databases.`;

// The model API is sometimes briefly overloaded; a retry after a short pause usually works.
const ATTEMPTS = 3;
const ATTEMPT_LIMIT_MS = 40_000;
const PAUSE_MS = [2_000, 5_000];

let agent: ReturnType<typeof buildAgent> | undefined;

function buildAgent() {
  return createAgent({
    model: platformModel({ effort: 'low' }),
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
    'Write your whole answer in the language this description is written in.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const started = Date.now();
  logger.info('brief.agent_started', {
    workspace_id: workspaceId,
    chars: text.length,
    tables: tableNames.length,
  });

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const result = await agent.invoke(
        { messages: [{ role: 'user', content: input }] },
        {
          ...traced('brief-draft', workspaceId),
          recursionLimit: 6,
          signal: AbortSignal.timeout(ATTEMPT_LIMIT_MS),
        },
      );
      const output = briefOutputSchema.parse(result.structuredResponse);
      logger.info('brief.agent_finished', {
        workspace_id: workspaceId,
        ms: Date.now() - started,
        attempt,
        ...usageOf(result.messages),
        rules: output.rules.length,
        languages: output.pack.languages.length,
        may_say: output.pack.maySay.length,
        must_not_say: output.pack.mustNotSay.length,
      });
      return output;
    } catch (error) {
      const timedOut = isTimeout(error);
      const busy = isBusyError(error);
      logger.warn('brief.agent_attempt_failed', {
        workspace_id: workspaceId,
        attempt,
        ms: Date.now() - started,
        reason: failureReason(error, timedOut, busy),
      });
      const retry = (timedOut || busy) && attempt < ATTEMPTS;
      if (!retry) {
        logger.error('brief.agent_failed', { workspace_id: workspaceId, ms: Date.now() - started });
        throw toUserError(timedOut, busy);
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS[attempt - 1] ?? 5_000));
    }
  }
  throw new HttpError(502, 'The AI could not draft this right now. Please try again.');
}

function failureReason(error: unknown, timedOut: boolean, busy: boolean): string {
  if (timedOut) return 'timeout';
  if (busy) return 'model_busy';
  if (isQuotaError(error)) return 'quota_exhausted';
  const status = (error as { status?: number }).status;
  return status ? `http_${status}` : (error as Error).name;
}

function toUserError(timedOut: boolean, busy: boolean): HttpError {
  if (busy) {
    return new HttpError(503, 'The AI service is busy right now. Please try again in a minute.');
  }
  if (timedOut) {
    return new HttpError(504, 'The AI is taking too long right now. Please try again in a minute.');
  }
  return new HttpError(502, 'The AI could not draft this right now. Please try again.');
}

function isTimeout(error: unknown): boolean {
  const name = (error as Error).name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** Model calls (more than 1 means a malformed answer was retried) and token use (usage_in/out). */
function usageOf(messages: BaseMessage[]) {
  // The agent adds a final summary message of its own; only replies with usage are real calls.
  const replies = messages.filter((m) => AIMessage.isInstance(m) && m.usage_metadata);
  const sum = (pick: (m: AIMessage) => number | undefined) =>
    replies.reduce((total, m) => total + (pick(m as AIMessage) ?? 0), 0);
  return {
    model_calls: replies.length,
    usage_in: sum((m) => m.usage_metadata?.input_tokens),
    usage_out: sum((m) => m.usage_metadata?.output_tokens),
  };
}
