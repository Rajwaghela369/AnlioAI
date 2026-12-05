import { addMessage } from '@/lib/chat/store';
import { getDb } from '@/lib/db/client';
import type { Decision } from '@/lib/decisions/types';
import { customerTag } from '@/lib/engine/dataset';
import { addMemories } from '@/lib/engine/sync';
import { logger } from '@/lib/logging/logger';
import { backOfficeFor, type RequestState } from './adapter';
import { writeCaseBrief } from './case-brief';
import type { Language } from '@/lib/frontline/types';
import { textsFor } from '@/lib/frontline/templates';
import type { Status } from './contract';

const FINAL: Status[] = ['Approved', 'Rejected', 'Done'];
const MAX_PER_RUN = 50;
const BRIEF_RETRY_AFTER_MS = 2 * 60_000;

type OpenEvent = {
  id: bigint;
  conversationId: string;
  requestPageId: string;
  decision: Decision | null;
  language: Language | undefined;
  workspaceId: string;
};

export type LoopResult = { checked: number; closed: number; briefs: number; failed: number };

/** One pass: closes requests staff finished, and retries briefs that failed. */
export async function runRequestLoop(): Promise<LoopResult> {
  const result: LoopResult = { checked: 0, closed: 0, briefs: 0, failed: 0 };
  const byWorkspace = groupByWorkspace(await openEvents());

  for (const [workspaceId, events] of byWorkspace) {
    try {
      const closed = await closeFinished(workspaceId, events, result);
      await addMemories(workspaceId, closed).catch((error: Error) =>
        logger.error('requests.memory_failed', { workspace_id: workspaceId, error }),
      );
    } catch (error) {
      result.failed += 1;
      logger.error('requests.workspace_failed', {
        workspace_id: workspaceId,
        error: error as Error,
      });
    }
  }

  for (const event of await briefsToRetry()) {
    try {
      if (await writeCaseBrief(event.workspaceId, event.id)) result.briefs += 1;
    } catch {
      result.failed += 1;
    }
  }
  if (result.closed || result.briefs || result.failed) logger.info('requests.loop', result);
  return result;
}

async function closeFinished(workspaceId: string, events: OpenEvent[], result: LoopResult) {
  const backOffice = await backOfficeFor(workspaceId);
  const memories: { nodeSet: string[]; text: string }[] = [];

  for (const event of events) {
    result.checked += 1;
    try {
      const state = await backOffice.readRequest(event.requestPageId);
      if (state.trashed) {
        await claim(event.id);
        continue;
      }
      if (!state.status || !FINAL.includes(state.status)) continue;
      if (!(await claim(event.id))) continue;

      await recordDecision(backOffice, event, state);
      await addMessage(event.conversationId, 'outcome', customerMessage(state, event.language));
      if (state.customer) {
        memories.push({ nodeSet: [customerTag(state.customer)], text: memoryText(event, state) });
      }
      result.closed += 1;
      logger.info('requests.closed', { workspace_id: workspaceId, status: state.status });
    } catch (error) {
      result.failed += 1;
      logger.error('requests.close_failed', { workspace_id: workspaceId, error: error as Error });
    }
  }
  return memories;
}

/** Writes the Decisions row; if that fails the claim is released so the next run tries again. */
async function recordDecision(
  backOffice: Awaited<ReturnType<typeof backOfficeFor>>,
  event: OpenEvent,
  state: RequestState,
) {
  try {
    await backOffice.createDecision({
      case: state.title ?? 'Request',
      caseType: state.type ?? undefined,
      outcome: outcomeOf(state.status),
      rule: event.decision?.rule?.text,
      decidedBy: state.owner ?? event.decision?.owner?.name,
      rationale: state.outcomeNote ?? undefined,
      date: today(),
    });
  } catch (error) {
    await getDb().agentEvent.update({ where: { id: event.id }, data: { closedAt: null } });
    throw error;
  }
}

/** Fixed wording in the chat's language; the staff's outcome note is added as they wrote it. */
function customerMessage(state: RequestState, language: Language | undefined): string {
  const texts = textsFor(language);
  const request = texts.request(state.type);
  const opening =
    state.status === 'Approved'
      ? texts.approved(request)
      : state.status === 'Rejected'
        ? texts.rejected(request)
        : texts.finished(request);
  return state.outcomeNote ? `${opening} ${texts.noteFromTeam(state.outcomeNote)}` : opening;
}

function memoryText(event: OpenEvent, state: RequestState): string {
  const about = state.subject ? ` about ${state.subject}` : '';
  return [
    `On ${today()}, the ${state.type ?? 'request'} request of customer ${state.customer}${about}`,
    `was closed as ${state.status} by ${state.owner ?? 'staff'}.`,
    event.decision?.rule ? `Rule: ${event.decision.rule.text}` : '',
    state.outcomeNote ? `Outcome note: ${state.outcomeNote}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function outcomeOf(status: Status | null): 'Approved' | 'Rejected' | undefined {
  return status === 'Approved' || status === 'Rejected' ? status : undefined;
}

async function claim(eventId: bigint): Promise<boolean> {
  const { count } = await getDb().agentEvent.updateMany({
    where: { id: eventId, closedAt: null },
    data: { closedAt: new Date() },
  });
  return count === 1;
}

async function openEvents(): Promise<OpenEvent[]> {
  const rows = await getDb().agentEvent.findMany({
    where: {
      requestPageId: { not: null },
      closedAt: null,
      conversation: { workspace: { status: 'active' } },
    },
    include: { conversation: { select: { workspaceId: true } } },
    orderBy: { id: 'asc' },
    take: MAX_PER_RUN,
  });
  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversationId,
    requestPageId: row.requestPageId!,
    decision: row.decision as Decision | null,
    language: (row.route as { language?: Language }).language,
    workspaceId: row.conversation.workspaceId,
  }));
}

async function briefsToRetry() {
  const rows = await getDb().agentEvent.findMany({
    where: {
      requestPageId: { not: null },
      briefedAt: null,
      createdAt: { lt: new Date(Date.now() - BRIEF_RETRY_AFTER_MS) },
      conversation: { workspace: { status: 'active' } },
    },
    include: { conversation: { select: { workspaceId: true } } },
    take: 5,
  });
  return rows.map((row) => ({ id: row.id, workspaceId: row.conversation.workspaceId }));
}

function groupByWorkspace(events: OpenEvent[]): Map<string, OpenEvent[]> {
  const groups = new Map<string, OpenEvent[]>();
  for (const event of events) {
    groups.set(event.workspaceId, [...(groups.get(event.workspaceId) ?? []), event]);
  }
  return groups;
}

const today = () => new Date().toISOString().slice(0, 10);
