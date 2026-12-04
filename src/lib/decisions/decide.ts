import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { proposeDecision } from './rule-agent';
import { rulesAndStaffFor } from './rules';
import type { Decision, DecisionContext, DecisionInput } from './types';
import { fallback, verify } from './verify';

/**
 * The decision path for anything with consequences: rules and staff from Notion, the rule
 * agent's proposal, then verify() in code. If the rule agent is unavailable a person still gets it.
 */
export async function decideRequest(workspaceId: string, input: DecisionInput): Promise<Decision> {
  const { rules, staff } = await rulesAndStaffFor(workspaceId);
  const ctx: DecisionContext = { ...input, rules, staff };

  let decision: Decision;
  try {
    decision = verify(await proposeDecision(workspaceId, ctx), ctx);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    decision = fallback(ctx, ['the rule agent was unavailable']);
  }

  logger.info('decision.made', {
    workspace_id: workspaceId,
    outcome: decision.outcome,
    priority: decision.priority,
    rule: decision.rule ? 1 : 0,
    owner: decision.owner ? 1 : 0,
    facts: decision.factsUsed.length,
    problems: decision.problems.length,
  });
  return decision;
}
