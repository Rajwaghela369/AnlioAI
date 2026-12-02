import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmOntology } from '@/lib/onboarding/ontology-step';

export async function POST() {
  return handleRoute('onboarding.ontology_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    return NextResponse.json(await confirmOntology(workspaceId));
  });
}
