import { NextResponse } from 'next/server';
import { handleRoute, HttpError } from '@/lib/api/http';
import { onboardingWorkspaceId } from '@/lib/api/session';
import { pdfToText } from '@/lib/onboarding/pdf-text';

export async function POST(request: Request) {
  return handleRoute('onboarding.brief_extract_error', async () => {
    await onboardingWorkspaceId();
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) throw new HttpError(400, 'Choose a PDF file to upload.');
    return NextResponse.json({ text: await pdfToText(file) });
  });
}
