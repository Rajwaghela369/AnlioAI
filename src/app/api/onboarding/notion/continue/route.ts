import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmNotion } from '@/lib/onboarding/notion-step';

export async function POST() {
  return handleRoute('onboarding.notion_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await confirmNotion(workspaceId));
  });
}
