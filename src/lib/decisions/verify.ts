import type { RequestType } from '@/lib/backoffice/contract';
import type { StaffRow } from '@/lib/backoffice/adapter';
import { makesPromise } from './promise';
import {
  ruleDecisionSchema,
  type Decision,
  type DecisionContext,
  type Ledger,
  type Owner,
} from './types';

const MAX_REASON = 300;
const SAFE_REASON = 'Our team will look at this and get back to you here.';

/**
 * Checks the rule agent's answer against what code knows for sure: the active rules, the facts
 * the tools read and the real staff. Anything that does not hold up falls back to a plain request.
 */
export function verify(raw: unknown, ctx: DecisionContext): Decision {
  const parsed = ruleDecisionSchema.safeParse(raw);
  if (!parsed.success) return fallback(ctx, ['the rule agent answered in the wrong shape']);
  const proposed = parsed.data;
  const problems: string[] = [];

  // The floor: the schema only allows a person; asking for a person is always a hand-over.
  const outcome = ctx.wantsPerson ? 'hand_over' : proposed.outcome;

  const rule = proposed.ruleUsed
    ? ctx.rules.find((r) => r.pageId === proposed.ruleUsed && r.active)
    : undefined;
  if (proposed.ruleUsed && !rule) problems.push('the cited rule is not an active rule');

  const factProblems = proposed.factsUsed.flatMap((claim) => checkFact(claim, ctx.ledger));
  if (factProblems.length > 0) {
    return fallback(ctx, [...problems, ...factProblems], proposed);
  }

  const approver = proposed.approver ?? rule?.approver ?? null;
  const owner = pickOwner(ctx.staff, approver, ctx.requestType);
  if (approver && owner && !owner.exact) {
    problems.push(`no ${approver} handles ${ctx.requestType}; sent to ${owner.name}`);
  }

  return {
    outcome,
    rule: rule ? { pageId: rule.pageId, text: rule.text } : null,
    owner,
    priority: proposed.priority,
    reason: cleanReason(proposed.reason),
    factsUsed: proposed.factsUsed,
    problems,
    proposed,
  };
}

/** Safe default: a person looks at it, routed by request type only. */
export function fallback(
  ctx: DecisionContext,
  problems: string[],
  proposed: Decision['proposed'] = null,
): Decision {
  return {
    outcome: ctx.wantsPerson ? 'hand_over' : 'human_request',
    rule: null,
    owner: pickOwner(ctx.staff, null, ctx.requestType),
    priority: proposed?.priority ?? 'Normal',
    reason: SAFE_REASON,
    factsUsed: [],
    problems,
    proposed,
  };
}

/** "orders:NH-10019.total = 309.98" must match what the tools read. */
function checkFact(claim: string, ledger: Ledger): string[] {
  const at = claim.indexOf('=');
  if (at < 0) return [`fact "${claim}" is not written as key = value`];
  const key = claim.slice(0, at).trim();
  const value = claim.slice(at + 1).trim();
  if (!(key in ledger)) return [`fact ${key} was never read`];
  return sameValue(ledger[key], value) ? [] : [`fact ${key} does not match the data`];
}

function sameValue(actual: Ledger[string], claimed: string): boolean {
  const plain = claimed
    .replace(/^["']|["']$/g, '')
    .replace(/[€$£]/g, '')
    .trim();
  if (typeof actual === 'number') {
    const number = Number(plain.replace(/,/g, ''));
    return Number.isFinite(number) && Math.abs(number - actual) < 0.01;
  }
  return (
    String(actual ?? '')
      .trim()
      .toLowerCase() === plain.toLowerCase()
  );
}

/**
 * Who gets the request: someone with the approver's role who handles this type, then anyone with
 * that role, then anyone who handles the type, then the first person listed.
 */
export function pickOwner(
  staff: StaffRow[],
  approver: string | null,
  type: RequestType,
): Owner | null {
  const handles = (p: StaffRow) => p.handles.some((h) => h.toLowerCase() === type.toLowerCase());
  const hasRole = (p: StaffRow) =>
    Boolean(approver && p.role && p.role.toLowerCase() === approver.toLowerCase());
  const asOwner = (p: StaffRow, exact: boolean): Owner => ({ name: p.name, role: p.role, exact });

  if (approver) {
    const best = staff.find((p) => hasRole(p) && handles(p)) ?? staff.find(hasRole);
    if (best) return asOwner(best, true);
  }
  const handler = staff.find(handles) ?? staff[0];
  return handler ? asOwner(handler, !approver) : null;
}

/** The reason is shown to the customer: short and without promises. */
function cleanReason(reason: string): string {
  const text = reason.replace(/\s+/g, ' ').trim().slice(0, MAX_REASON);
  if (!text || makesPromise(text)) return SAFE_REASON;
  return text;
}
