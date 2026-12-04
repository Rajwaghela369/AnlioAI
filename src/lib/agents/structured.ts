import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { createAgent, toolStrategy } from 'langchain';
import type { z } from 'zod';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { isBusyError, isQuotaError, platformModel, traced, type ReasoningEffort } from './model';

// The model API is sometimes briefly overloaded; a retry after a short pause usually works.
const ATTEMPTS = 3;
const ATTEMPT_LIMIT_MS = 40_000;
const PAUSE_MS = [2_000, 5_000];

type StructuredTask<S extends z.ZodObject> = {
  /** Event prefix and trace name, e.g. "brief" → brief.agent_started. */
  name: string;
  instructions: string;
  schema: S;
  effort?: ReasoningEffort;
};

/** A tool-less agent that answers once in a fixed Zod shape. */
export function structuredAgent<S extends z.ZodObject>(task: StructuredTask<S>) {
  const agent = createAgent({
    model: platformModel({ effort: task.effort ?? 'low' }),
    tools: [],
    systemPrompt: task.instructions,
    // On a malformed answer the model is told what was wrong and tries again.
    responseFormat: toolStrategy(task.schema, { handleError: true }),
  });

  /** Runs with retries, a time limit and stage logs (counts only, never the text). */
  return function run(
    workspaceId: string,
    input: string,
    logFields: Record<string, number> = {},
  ): Promise<z.infer<S>> {
    return withRetries(
      task.name,
      workspaceId,
      { chars: input.length, ...logFields },
      async (signal) => {
        const result = await agent.invoke(
          { messages: [{ role: 'user', content: input }] },
          { ...traced(`${task.name}-draft`, workspaceId), recursionLimit: 6, signal },
        );
        // The answer is validated again here, so the loose generic typing is safe.
        const value = task.schema.parse(
          (result as { structuredResponse?: unknown }).structuredResponse,
        );
        return { value, messages: result.messages };
      },
    );
  };
}

/**
 * Runs one agent attempt at a time: retries when the model is busy or slow, logs each stage,
 * and turns failures into plain HttpErrors. Each attempt must start from a clean state.
 */
export async function withRetries<T>(
  name: string,
  workspaceId: string,
  logFields: Record<string, number>,
  attempt: (signal: AbortSignal) => Promise<{ value: T; messages: BaseMessage[] }>,
): Promise<T> {
  const started = Date.now();
  const base = { workspace_id: workspaceId };
  logger.info(`${name}.agent_started`, { ...base, ...logFields });

  for (let n = 1; n <= ATTEMPTS; n++) {
    try {
      const { value, messages } = await attempt(AbortSignal.timeout(ATTEMPT_LIMIT_MS));
      logger.info(`${name}.agent_finished`, {
        ...base,
        ms: Date.now() - started,
        attempt: n,
        ...usageOf(messages),
      });
      return value;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const timedOut = isTimeout(error);
      const busy = isBusyError(error);
      logger.warn(`${name}.agent_attempt_failed`, {
        ...base,
        attempt: n,
        ms: Date.now() - started,
        reason: failureReason(error, timedOut, busy),
      });
      if (!(timedOut || busy) || n === ATTEMPTS) {
        logger.error(`${name}.agent_failed`, { ...base, ms: Date.now() - started });
        throw toUserError(timedOut, busy);
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS[n - 1] ?? 5_000));
    }
  }
  throw toUserError(false, false);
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
  return new HttpError(502, 'The AI could not do this right now. Please try again.');
}

function isTimeout(error: unknown): boolean {
  const name = (error as Error).name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** Model calls (more than 1 means a malformed answer was retried) and token use. */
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
