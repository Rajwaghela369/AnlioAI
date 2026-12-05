import { HttpError } from '@/lib/api/http';
import { getConversation, type Rating } from '@/lib/chat/store';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import type { TurnContext } from './context';
import type { Route } from './types';

export const FEEDBACK_REASONS = [
  'wrong_info',
  'not_answered',
  'not_helpful',
  'tone_or_language',
  'other',
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

/** One signal per topic and chat, so a repeated question is not counted twice. */
export async function noteMissingInfo(ctx: TurnContext, topic: string) {
  const db = getDb();
  const clean = topic.trim().toLowerCase();
  const seen = await db.signal.findFirst({
    where: { conversationId: ctx.conversationId, kind: 'missing_info', topic: clean },
  });
  if (seen) return;
  await db.signal.create({
    data: {
      workspaceId: ctx.workspaceId,
      kind: 'missing_info',
      topic: clean,
      caseType: ctx.route.caseType,
      conversationId: ctx.conversationId,
    },
  });
  logger.info('signal.missing_info', { workspace_id: ctx.workspaceId });
}

type Feedback = { rating: Rating; reason?: FeedbackReason; note?: string };

/** Stores 👍/👎 on an agent reply; a 👎 also becomes a signal. Changing your mind replaces it. */
export async function giveFeedback(
  workspaceId: string,
  conversationId: string,
  messageId: bigint,
  feedback: Feedback,
) {
  await getConversation(workspaceId, conversationId);
  const db = getDb();
  const message = await db.message.findFirst({
    where: { id: messageId, conversationId, role: 'agent' },
  });
  if (!message) throw new HttpError(404, 'This reply was not found.');

  const down = feedback.rating === 'down';
  await db.message.update({
    where: { id: messageId },
    data: {
      feedback: feedback.rating,
      feedbackReason: down ? (feedback.reason ?? 'other') : null,
      feedbackNote: down ? feedback.note || null : null,
    },
  });
  await db.signal.deleteMany({
    where: { messageId, kind: 'thumbs_down', reviewedAt: null },
  });
  if (down) {
    const event = await db.agentEvent.findFirst({ where: { messageId } });
    await db.signal.create({
      data: {
        workspaceId,
        kind: 'thumbs_down',
        topic: feedback.reason ?? 'other',
        caseType: event ? (event.route as Route).caseType : null,
        conversationId,
        messageId,
      },
    });
  }
  logger.info('feedback.given', {
    workspace_id: workspaceId,
    rating: feedback.rating,
    reason: down ? (feedback.reason ?? 'other') : undefined,
  });
}
