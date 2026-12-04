import { z } from 'zod';
import { PRIORITIES, REQUEST_TYPES, type RequestType } from '@/lib/backoffice/contract';
import type { RuleRow, StaffRow } from '@/lib/backoffice/adapter';

export const OUTCOMES = ['human_request', 'hand_over'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What the tools actually read this turn, e.g. `orders:NH-10019.total` → 309.98. Never filled by the AI. */
export type Ledger = Record<string, string | number | boolean | null>;

export type DecisionInput = {
  requestType: RequestType;
  /** The record the request is about, e.g. `orders:NH-10019`, if known. */
  reference: string | null;
  /** The customer's request in their own words (one or two sentences). */
  ask: string;
  /** The customer asked for a person. */
  wantsPerson: boolean;
  ledger: Ledger;
};

export const ruleDecisionSchema = z.object({
  outcome: z.enum(OUTCOMES),
  ruleUsed: z.string().nullable().describe('pageId of the rule that applies, or null'),
  approver: z.string().nullable().describe('a role from Staff & Roles, or null'),
  priority: z.enum(PRIORITIES),
  factsUsed: z
    .array(z.string())
    .describe('facts from the ledger the decision relies on, written as "key = value"'),
  reason: z.string().describe('one or two plain sentences for the customer, no promises'),
});
export type RuleDecision = z.infer<typeof ruleDecisionSchema>;

export type Owner = { name: string; role: string | null; exact: boolean };

export type Decision = {
  outcome: Outcome;
  rule: { pageId: string; text: string } | null;
  owner: Owner | null;
  priority: (typeof PRIORITIES)[number];
  reason: string;
  factsUsed: string[];
  /** Why parts of the agent's answer were not trusted; shown in the inspector. */
  problems: string[];
  /** The rule agent's own answer, kept for the inspector. */
  proposed: RuleDecision | null;
};

export type DecisionContext = DecisionInput & { rules: RuleRow[]; staff: StaffRow[] };

export { REQUEST_TYPES };
