import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { logger } from '@/lib/logging/logger';
import { getMessages, sendMessage } from '@/lib/frontline/chat';
import { sendMessageSchema } from '@/lib/frontline/types';

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f-]{36}$/i;

async function conversationId(params: Params['params']) {
  const { id } = await params;
  if (!UUID.test(id)) throw new HttpError(404, 'This conversation was not found.');
  return id;
}

/** New messages since `after`, e.g. a staff outcome posted by the worker. */
export async function GET(request: Request, { params }: Params) {
  return handleRoute('chat.messages_error', async () => {
    const workspaceId = await activeWorkspaceId();
    const after = new URL(request.url).searchParams.get('after') ?? undefined;
    const messages = await getMessages(workspaceId, await conversationId(params), after);
    return NextResponse.json({ messages });
  });
}

/** Streams newline-delimited JSON: { type: 'text' | 'replace' | 'done' | 'error', … }. */
export async function POST(request: Request, { params }: Params) {
  return handleRoute('chat.send_error', async () => {
    const workspaceId = await activeWorkspaceId();
    const id = await conversationId(params);
    const body = sendMessageSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Type a message first.');
    }
    const run = await sendMessage(workspaceId, id, body.data.text);

    const encoder = new TextEncoder();
    // The tab may close mid-reply; the turn still finishes and is saved, we just stop sending.
    let gone = false;
    const stream = new ReadableStream({
      cancel() {
        gone = true;
      },
      async start(controller) {
        const send = (event: Record<string, unknown>) => {
          if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          const result = await run({
            onText: (text) => send({ type: 'text', text }),
            onReplace: (text) => send({ type: 'replace', text }),
          });
          send({ type: 'done', ...result });
        } catch (error) {
          if (!(error instanceof HttpError)) {
            logger.error('chat.stream_error', { error: (error as Error).name });
          }
          send({
            type: 'error',
            error:
              error instanceof HttpError
                ? error.message
                : 'Something went wrong on our side. Please try again.',
          });
        } finally {
          if (!gone) controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-cache',
        'x-accel-buffering': 'no',
      },
    });
  });
}
