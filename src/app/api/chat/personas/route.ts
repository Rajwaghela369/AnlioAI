import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { getPersonas } from '@/lib/frontline/chat';

export async function GET() {
  return handleRoute('chat.personas_error', async () => {
    const workspaceId = await activeWorkspaceId();
    return NextResponse.json({ personas: await getPersonas(workspaceId) });
  });
}
