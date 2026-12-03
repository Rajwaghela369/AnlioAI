import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { suggestBackOffice } from '@/lib/onboarding/back-office-step';

export async function POST() {
  return handleRoute('onboarding.backoffice_suggest_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json({ choices: await suggestBackOffice(workspaceId) });
  });
}
