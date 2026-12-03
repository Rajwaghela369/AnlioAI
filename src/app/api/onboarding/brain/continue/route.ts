import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmBrain } from '@/lib/onboarding/brain-step';

export async function POST() {
  return handleRoute('onboarding.brain_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await confirmBrain(workspaceId));
  });
}
