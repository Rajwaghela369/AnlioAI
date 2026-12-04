import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { getBuildDraft } from '@/lib/onboarding/build-step';

export async function GET() {
  return handleRoute('onboarding.build_status_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await getBuildDraft(workspaceId));
  });
}
