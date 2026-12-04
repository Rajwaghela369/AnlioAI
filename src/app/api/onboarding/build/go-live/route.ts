import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { goLive } from '@/lib/onboarding/build-step';

export async function POST() {
  return handleRoute('onboarding.build_go_live_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await goLive(workspaceId));
  });
}
