import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { connectBrain } from '@/lib/onboarding/brain-step';
import { connectBrainSchema } from '@/lib/onboarding/brain-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.brain_connect_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = connectBrainSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Paste your Cognee URL and key.');
    }
    return NextResponse.json(await connectBrain(workspaceId, body.data.baseUrl, body.data.apiKey));
  });
}
