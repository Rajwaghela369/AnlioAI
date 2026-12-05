import { HttpError } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { Prisma } from '@/generated/prisma/client';

export type MessageRole = 'customer' | 'agent' | 'outcome';

export type ChatMessage = {
  id: string;
  role: MessageRole;
  text: string;
  hasImage: boolean;
  createdAt: string;
};

export type TurnEvent = {
  route: Prisma.InputJsonValue;
  tools?: Prisma.InputJsonValue;
  decision?: Prisma.InputJsonValue;
  requestPageId?: string;
  facts?: Prisma.InputJsonValue;
};

export async function startConversation(workspaceId: string, customerKey: string) {
  const row = await getDb().conversation.create({ data: { workspaceId, customerKey } });
  return row.id;
}

/** The conversation, only if it belongs to this workspace. */
export async function getConversation(workspaceId: string, conversationId: string) {
  const row = await getDb().conversation.findFirst({ where: { id: conversationId, workspaceId } });
  if (!row) throw new HttpError(404, 'This conversation was not found.');
  return row;
}

export async function addMessage(
  conversationId: string,
  role: MessageRole,
  text: string,
  hasImage = false,
) {
  const row = await getDb().message.create({ data: { conversationId, role, text, hasImage } });
  return toMessage(row);
}

/** Messages in order; `afterId` lets an open chat fetch only what is new. */
export async function listMessages(conversationId: string, afterId?: string) {
  const rows = await getDb().message.findMany({
    where: { conversationId, ...(afterId ? { id: { gt: BigInt(afterId) } } : {}) },
    orderBy: { id: 'asc' },
  });
  return rows.map(toMessage);
}

export async function recordEvent(conversationId: string, event: TurnEvent): Promise<bigint> {
  const row = await getDb().agentEvent.create({
    data: {
      conversationId,
      route: event.route,
      tools: event.tools ?? [],
      decision: event.decision,
      requestPageId: event.requestPageId,
      facts: event.facts,
    },
  });
  return row.id;
}

function toMessage(row: {
  id: bigint;
  role: string;
  text: string;
  hasImage: boolean;
  createdAt: Date;
}): ChatMessage {
  return {
    id: row.id.toString(),
    role: row.role as MessageRole,
    text: row.text,
    hasImage: row.hasImage,
    createdAt: row.createdAt.toISOString(),
  };
}
