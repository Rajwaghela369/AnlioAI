import { HttpError } from '@/lib/api/http';
import { backOfficeFor } from '@/lib/backoffice/adapter';
import type { RequestType } from '@/lib/backoffice/contract';
import { decideRequest } from '@/lib/decisions/decide';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { withNotion } from '@/lib/notion/errors';
import type { TurnContext } from './context';

export type StartRequestInput = {
  requestType: RequestType;
  /** A record code, e.g. NH-10019. */
  reference: string | null;
  /** The customer's request in one or two sentences. */
  summary: string;
  wantsPerson: boolean;
};

/** What the agent is told; internal checks and staff names stay out of the reply. */
export type StartedRequest = {
  started: true;
  outcome: 'human_request' | 'hand_over';
  handledBy: string;
  priority: string;
  reason: string;
};

/**
 * The only way the front-line acts: read the facts, decide (rule agent + verify), then write
 * the request to Notion. One request per turn; a retried attempt gets the same result back.
 */
export async function startRequest(
  ctx: TurnContext,
  input: StartRequestInput,
): Promise<StartedRequest> {
  if (ctx.decision && ctx.requestPageId) return toAnswer(ctx);

  const record = input.reference ? await findRecord(ctx, input.reference) : null;
  const decision = await decideRequest(ctx.workspaceId, {
    requestType: input.requestType,
    reference: record ? `${record.table}:${record.code}` : null,
    ask: input.summary,
    wantsPerson: input.wantsPerson || ctx.route.wantsPerson,
    ledger: ctx.ledger,
  });

  const pageId = await withNotion('frontline.request_failed', ctx.workspaceId, async () => {
    const backOffice = await backOfficeFor(ctx.workspaceId);
    return backOffice.createRequest({
      title: `${input.requestType}: ${record?.code ?? ctx.customerCode}`,
      type: input.requestType,
      customer: ctx.customerCode,
      subject: record?.code,
      amount: record?.amount,
      priority: backOffice.hasPriority() ? decision.priority : undefined,
      owner: decision.owner?.name,
    });
  });
  ctx.decision = decision;
  ctx.requestPageId = pageId;
  logger.info('frontline.request_started', {
    workspace_id: ctx.workspaceId,
    outcome: decision.outcome,
    priority: decision.priority,
  });
  return toAnswer(ctx);
}

/** Status and outcome note of this customer's requests, newest first. */
export async function myRequests(ctx: TurnContext) {
  const events = await getDb().agentEvent.findMany({
    where: {
      requestPageId: { not: null },
      conversation: { workspaceId: ctx.workspaceId, customerKey: ctx.personaKey },
    },
    orderBy: { id: 'desc' },
    take: 5,
  });
  if (events.length === 0) return [];
  const backOffice = await withNotion('frontline.requests_failed', ctx.workspaceId, () =>
    backOfficeFor(ctx.workspaceId),
  );
  const requests = await Promise.all(
    events.map(async (event) => {
      const state = await withNotion('frontline.requests_failed', ctx.workspaceId, () =>
        backOffice.readRequest(event.requestPageId!),
      );
      const route = event.route as { requestType?: string; reference?: string };
      return {
        type: route.requestType ?? 'Request',
        about: route.reference ?? null,
        startedAt: event.createdAt.toISOString().slice(0, 10),
        status: state.status ?? 'unknown',
        outcomeNote: decided(state.status) ? state.outcomeNote : null,
      };
    }),
  );
  if (requests.some((r) => decided(r.status))) ctx.staffDecided = true;
  return requests;
}

const decided = (status: string | null) => ['Approved', 'Rejected', 'Done'].includes(status ?? '');

/** The referenced record, read through the customer's own data so its facts are in the ledger. */
async function findRecord(ctx: TurnContext, code: string) {
  const record =
    (await ctx.data.findOwned(code.trim())) ?? (await ctx.data.findPublic(code.trim()));
  if (!record) return null;
  const type = ctx.ontology.types.find((t) => t.name === record.type)!;
  const money = type.fields.find((f) => f.type === 'money' && f.privacy === 'normal');
  const amount = money ? Number(record.fields[money.name]) : undefined;
  return {
    table: type.table,
    code: record.code,
    amount: Number.isFinite(amount) ? amount : undefined,
  };
}

function toAnswer(ctx: TurnContext): StartedRequest {
  const decision = ctx.decision;
  if (!decision) throw new HttpError(500, 'No decision was made.');
  return {
    started: true,
    outcome: decision.outcome,
    handledBy: decision.owner?.role ?? 'our team',
    priority: decision.priority,
    reason: decision.reason,
  };
}
