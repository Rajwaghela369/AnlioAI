import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { writeInsights } from '@/lib/insights/analyst';

export async function POST() {
  return handleRoute('insights.route_error', async () => {
    const workspaceId = await activeWorkspaceId();
    return NextResponse.json(await writeInsights(workspaceId));
  });
}
