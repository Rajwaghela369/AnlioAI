import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { saveTeam } from '@/lib/onboarding/back-office-step';
import { teamSchema } from '@/lib/onboarding/back-office-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.backoffice_team_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = teamSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Check the people you added.');
    }
    return NextResponse.json(await saveTeam(workspaceId, body.data));
  });
}
