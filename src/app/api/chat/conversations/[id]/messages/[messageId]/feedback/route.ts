import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { FEEDBACK_REASONS, giveFeedback } from '@/lib/frontline/signals';

type Params = { params: Promise<{ id: string; messageId: string }> };

const UUID = /^[0-9a-f-]{36}$/i;
const NUMBER = /^\d{1,18}$/;

const feedbackSchema = z.object({
  rating: z.enum(['up', 'down']),
  reason: z.enum(FEEDBACK_REASONS).optional(),
  note: z.string().trim().max(300, 'Keep the note under 300 characters.').optional(),
});

/** 👍 or 👎 on one agent reply; a 👎 may carry a reason and a short note. */
export async function POST(request: Request, { params }: Params) {
  return handleRoute('chat.feedback_error', async () => {
    const workspaceId = await activeWorkspaceId();
    const { id, messageId } = await params;
    if (!UUID.test(id) || !NUMBER.test(messageId)) {
      throw new HttpError(404, 'This reply was not found.');
    }
    const body = feedbackSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Choose 👍 or 👎.');
    }
    await giveFeedback(workspaceId, id, BigInt(messageId), body.data);
    return NextResponse.json({ ok: true });
  });
}
