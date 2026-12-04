import { z } from 'zod';
import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { logger } from '@/lib/logging/logger';
import { startOntologyChat } from '@/lib/onboarding/ontology-step';
import { MAX_CHAT_CHARS } from '@/lib/onboarding/ontology-types';

const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Type a message first.')
    .max(MAX_CHAT_CHARS, `Keep messages under ${MAX_CHAT_CHARS} characters.`),
});

/** Streams newline-delimited JSON: { type: 'text' | 'change' | 'done' | 'error', … }. */
export async function POST(request: Request) {
  return handleRoute('onboarding.ontology_chat_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = chatRequestSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Type a message first.');
    }
    const run = await startOntologyChat(workspaceId, body.data.message);

    const encoder = new TextEncoder();
    // The owner may close the tab mid-reply; the map is still saved, we just stop sending.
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
            onChange: (note) => send({ type: 'change', note }),
          });
          send({ type: 'done', ...result });
        } catch (error) {
          if (!(error instanceof HttpError)) {
            logger.error('onboarding.ontology_chat_stream_error', { error: (error as Error).name });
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
