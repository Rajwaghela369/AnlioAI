import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { getPreviewDraft } from '@/lib/onboarding/preview-step';

export async function GET() {
  return handleRoute('onboarding.preview_status_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json({ draft: await getPreviewDraft(workspaceId) });
  });
}
