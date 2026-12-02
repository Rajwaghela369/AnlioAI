import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmBrief } from '@/lib/onboarding/brief-step';
import { continueBriefSchema } from '@/lib/onboarding/brief-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.brief_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = continueBriefSchema.safeParse(await readJson(request));
    if (!body.success) {
      const issue = body.error.issues[0];
      throw new HttpError(
        400,
        `Check "${issue?.path.slice(1).join(' → ') || 'the form'}": ${issue?.message ?? 'invalid'}`,
      );
    }
    return NextResponse.json(await confirmBrief(workspaceId, body.data.brief));
  });
}
