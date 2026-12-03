import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { choosePreview } from '@/lib/onboarding/preview-step';

const chooseSchema = z.object({ choice: z.enum(['default', 'compiled']) });

export async function POST(request: Request) {
  return handleRoute('onboarding.preview_choose_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = chooseSchema.safeParse(await readJson(request));
    if (!body.success) throw new HttpError(400, 'Pick one of the two brains.');
    return NextResponse.json(await choosePreview(workspaceId, body.data.choice));
  });
}
