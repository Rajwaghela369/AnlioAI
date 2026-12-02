import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { chatOntology } from '@/lib/onboarding/ontology-step';
import { MAX_CHAT_CHARS } from '@/lib/onboarding/ontology-types';

const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Type a message first.')
    .max(MAX_CHAT_CHARS, `Keep messages under ${MAX_CHAT_CHARS} characters.`),
});

export async function POST(request: Request) {
  return handleRoute('onboarding.ontology_chat_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = chatRequestSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Type a message first.');
    }
    return NextResponse.json(await chatOntology(workspaceId, body.data.message));
  });
}
