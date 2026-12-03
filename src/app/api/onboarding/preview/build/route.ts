import { after, NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { startPreviewBuild } from '@/lib/onboarding/preview-step';

export async function POST() {
  return handleRoute('onboarding.preview_build_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const { draft, run } = await startPreviewBuild(workspaceId);
    // The build takes minutes; the screen polls /status meanwhile.
    after(run);
    return NextResponse.json(draft);
  });
}
