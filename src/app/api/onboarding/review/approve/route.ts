import { after, NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { approveReview } from '@/lib/onboarding/review-step';

export async function POST() {
  return handleRoute('onboarding.review_approve_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const { next, run } = await approveReview(workspaceId);
    after(run);
    return NextResponse.json({ next });
  });
}
