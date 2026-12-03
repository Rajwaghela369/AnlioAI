import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { discoverBackOffice } from '@/lib/onboarding/back-office-step';

export async function POST() {
  return handleRoute('onboarding.backoffice_discover_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json({ databases: await discoverBackOffice(workspaceId) });
  });
}
