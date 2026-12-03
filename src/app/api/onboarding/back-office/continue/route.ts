import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmBackOffice } from '@/lib/onboarding/back-office-step';

export async function POST() {
  return handleRoute('onboarding.backoffice_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await confirmBackOffice(workspaceId));
  });
}
