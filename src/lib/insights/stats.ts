import { getDb } from '@/lib/db/client';
import type { Decision } from '@/lib/decisions/types';
import type { Route, ToolUse } from '@/lib/frontline/types';

/** This week's numbers, counted in code so the report never shows a made-up figure. */
export type WeekStats = {
  conversations: number;
  customers: number;
  customerMessages: number;
  caseTypes: Record<string, number>;
  requestTypes: Record<string, number>;
  requestsStarted: number;
  handOvers: number;
  urgent: number;
  safetyDefaults: number;
  requestsClosed: number;
  requestsOpen: number;
  medianHoursToClose: number | null;
  rulesUsed: { text: string; count: number }[];
  toolFailures: number;
  thumbsUp: number;
  thumbsDown: number;
  downReasons: Record<string, number>;
  missingInfo: { topic: string; count: number }[];
};

export async function weekStats(workspaceId: string, start: Date, end: Date): Promise<WeekStats> {
  const db = getDb();
  const inWorkspace = { conversation: { workspaceId } };
  const period = { gte: start, lte: end };

  const [conversations, customerMessages, events, closed, requestsOpen, rated, signals] =
    await Promise.all([
      db.conversation.findMany({
        where: { workspaceId, startedAt: period },
        select: { customerKey: true },
      }),
      db.message.count({ where: { ...inWorkspace, role: 'customer', createdAt: period } }),
      db.agentEvent.findMany({ where: { ...inWorkspace, createdAt: period } }),
      db.agentEvent.findMany({
        where: { ...inWorkspace, closedAt: period, requestPageId: { not: null } },
        select: { createdAt: true, closedAt: true },
      }),
      db.agentEvent.count({
        where: { ...inWorkspace, requestPageId: { not: null }, closedAt: null },
      }),
      db.message.findMany({
        where: { ...inWorkspace, createdAt: period, feedback: { not: null } },
        select: { feedback: true, feedbackReason: true },
      }),
      db.signal.findMany({
        where: { workspaceId, kind: 'missing_info', createdAt: period },
        select: { topic: true },
      }),
    ]);

  const caseTypes: Record<string, number> = {};
  const requestTypes: Record<string, number> = {};
  const rules = new Map<string, number>();
  let requestsStarted = 0;
  let handOvers = 0;
  let urgent = 0;
  let safetyDefaults = 0;
  let toolFailures = 0;

  for (const event of events) {
    const route = event.route as Route;
    const decision = event.decision as Decision | null;
    caseTypes[route.caseType] = (caseTypes[route.caseType] ?? 0) + 1;
    toolFailures += (event.tools as ToolUse[]).filter((t) => !t.ok).length;
    if (!event.requestPageId || !decision) continue;
    requestsStarted += 1;
    const type = route.requestType ?? 'Other';
    requestTypes[type] = (requestTypes[type] ?? 0) + 1;
    if (decision.outcome === 'hand_over') handOvers += 1;
    if (decision.priority === 'Urgent') urgent += 1;
    if (decision.rule) rules.set(decision.rule.text, (rules.get(decision.rule.text) ?? 0) + 1);
    else safetyDefaults += 1;
  }

  return {
    conversations: conversations.length,
    customers: new Set(conversations.map((c) => c.customerKey)).size,
    customerMessages,
    caseTypes,
    requestTypes,
    requestsStarted,
    handOvers,
    urgent,
    safetyDefaults,
    requestsClosed: closed.length,
    requestsOpen,
    medianHoursToClose: median(
      closed.map((e) => (e.closedAt!.getTime() - e.createdAt.getTime()) / 3600_000),
    ),
    rulesUsed: [...rules]
      .map(([text, count]) => ({ text, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    toolFailures,
    thumbsUp: rated.filter((m) => m.feedback === 'up').length,
    thumbsDown: rated.filter((m) => m.feedback === 'down').length,
    downReasons: countBy(rated.filter((m) => m.feedback === 'down').map((m) => m.feedbackReason)),
    missingInfo: Object.entries(countBy(signals.map((s) => s.topic)))
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)];
  return Math.round(middle * 10) / 10;
}

function countBy(values: (string | null)[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value ?? 'other'] = (counts[value ?? 'other'] ?? 0) + 1;
  return counts;
}
