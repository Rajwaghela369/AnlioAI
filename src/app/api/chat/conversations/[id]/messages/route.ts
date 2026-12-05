import { NextResponse } from 'next/server';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { activeWorkspaceId } from '@/lib/api/session';
import { logger } from '@/lib/logging/logger';
import { getMessages, sendMessage } from '@/lib/frontline/chat';
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '@/lib/frontline/image-check';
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

/** JSON `{ text }`, or a form with `text` and an optional `image` (jpg, png, webp; up to 5 MB). */
async function readMessage(request: Request): Promise<{ text: string; image: Buffer | null }> {
  if (!request.headers.get('content-type')?.includes('multipart/form-data')) {
    return { text: parseText(await readJson(request)), image: null };
  }
  const form = await request.formData().catch(() => {
    throw new HttpError(400, 'We could not read that upload.');
  });
  const text = parseText({ text: form.get('text') ?? '' });
  const file = form.get('image');
  if (!(file instanceof File) || file.size === 0) return { text, image: null };
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new HttpError(400, 'Send a JPG, PNG or WebP image.');
  }
  if (file.size > MAX_IMAGE_BYTES) throw new HttpError(400, 'Images can be up to 5 MB.');
  return { text, image: Buffer.from(await file.arrayBuffer()) };
}

function parseText(body: unknown): string {
  const parsed = sendMessageSchema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Type a message first.');
  }
  return parsed.data.text;
}

/** Streams newline-delimited JSON: { type: 'text' | 'replace' | 'done' | 'error', … }. */
export async function POST(request: Request, { params }: Params) {
  return handleRoute('chat.send_error', async () => {
    const workspaceId = await activeWorkspaceId();
    const id = await conversationId(params);
    const { text, image } = await readMessage(request);
    const run = await sendMessage(workspaceId, id, text, image);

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
