import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { applyBackOffice } from '@/lib/onboarding/back-office-step';
import { applySchema } from '@/lib/onboarding/back-office-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.backoffice_apply_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = applySchema.safeParse(await readJson(request));
    if (!body.success) throw new HttpError(400, 'Choose how to set up your back office.');
    return NextResponse.json(await applyBackOffice(workspaceId, body.data));
  });
}
