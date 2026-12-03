import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { askPreview } from '@/lib/onboarding/preview-step';
import { MAX_QUESTION_CHARS } from '@/lib/onboarding/preview-types';

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Type a question first.')
    .max(MAX_QUESTION_CHARS, `Keep questions under ${MAX_QUESTION_CHARS} characters.`),
});

export async function POST(request: Request) {
  return handleRoute('onboarding.preview_ask_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = askSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Type a question first.');
    }
    return NextResponse.json(await askPreview(workspaceId, body.data.question));
  });
}
