import { after, NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { retryBuild } from '@/lib/onboarding/build-step';

export async function POST() {
  return handleRoute('onboarding.build_retry_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const { draft, run } = await retryBuild(workspaceId);
    after(run);
    return NextResponse.json(draft);
  });
}
