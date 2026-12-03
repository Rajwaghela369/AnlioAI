import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmPreview } from '@/lib/onboarding/preview-step';

export async function POST() {
  return handleRoute('onboarding.preview_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await confirmPreview(workspaceId));
  });
}
