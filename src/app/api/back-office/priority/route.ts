import { NextResponse } from 'next/server';
import { handleRoute } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { addPriorityField } from '@/lib/home/home';

export async function POST() {
  return handleRoute('backoffice.priority_error', async () => {
    const workspaceId = await activeWorkspaceId();
    await addPriorityField(workspaceId);
    return NextResponse.json({ ok: true });
  });
}
