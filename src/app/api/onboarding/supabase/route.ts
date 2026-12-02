import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { connectSupabase } from '@/lib/onboarding/supabase-step';
import { connectRequestSchema } from '@/lib/onboarding/supabase-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.supabase_connect_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = connectRequestSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Paste the connection string');
    }
    const draft = await connectSupabase(workspaceId, body.data.connectionString);
    return NextResponse.json(draft);
  });
}
