import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { connectNotion } from '@/lib/onboarding/notion-step';
import { connectNotionSchema } from '@/lib/onboarding/notion-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.notion_connect_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = connectNotionSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(
        400,
        body.error.issues[0]?.message ?? 'Paste your Notion key and page link.',
      );
    }
    return NextResponse.json(await connectNotion(workspaceId, body.data.token, body.data.pageUrl));
  });
}
