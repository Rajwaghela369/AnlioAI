import { handleRoute, HttpError, readJson } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { askBrain } from '@/lib/onboarding/build-step';
import { askSchema } from '@/lib/onboarding/build-types';

export async function POST(request: Request) {
  return handleRoute('onboarding.build_ask_error', async () => {
    const workspaceId = await onboardingWorkspaceId();
    const body = askSchema.safeParse(await readJson(request));
    if (!body.success) {
      throw new HttpError(400, body.error.issues[0]?.message ?? 'Type a question first.');
    }
    const stream = await askBrain(workspaceId, body.data.question);
    return new Response(stream, {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-cache',
        'x-accel-buffering': 'no',
      },
    });
  });
}
