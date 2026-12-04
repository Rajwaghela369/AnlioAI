import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { startChat } from '@/lib/frontline/chat';
import { startChatSchema } from '@/lib/frontline/types';

export async function POST(request: Request) {
  return handleRoute('chat.start_error', async () => {
    const workspaceId = await activeWorkspaceId();
    const body = startChatSchema.safeParse(await readJson(request));
    if (!body.success) throw new HttpError(400, 'Pick a customer from the list.');
    return NextResponse.json(await startChat(workspaceId, body.data.customerKey));
  });
}
