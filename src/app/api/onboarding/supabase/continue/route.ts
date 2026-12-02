import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { confirmSupabase } from '@/lib/onboarding/supabase-step';
import { continueRequestSchema } from '@/lib/onboarding/supabase-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.supabase_continue_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = continueRequestSchema.safeParse(await readJson(request));
    if (!body.success) throw new HttpError(400, 'The column flags are not valid.');
    return NextResponse.json(await confirmSupabase(workspaceId, body.data.flags));
  });
}
