import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { draftBrief } from '@/lib/onboarding/brief-step';
import { draftRequestSchema } from '@/lib/onboarding/brief-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.brief_draft_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = draftRequestSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Describe your business first.');
    }
    return NextResponse.json(await draftBrief(workspaceId, body.data.text));
  });
}
