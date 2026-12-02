import { extractText, getDocumentProxy } from 'unpdf';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { MAX_BRIEF_CHARS, MAX_PDF_BYTES } from './brief-types';

/** Text of an uploaded PDF; the file itself is never stored. */
export async function pdfToText(file: File): Promise<string> {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    throw new HttpError(400, 'Upload a PDF file.');
  }
  if (file.size > MAX_PDF_BYTES) throw new HttpError(400, 'The PDF is larger than 5 MB.');

  let text: string;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    text = (await extractText(pdf, { mergePages: true })).text;
  } catch (error) {
    logger.error('onboarding.pdf_read_failed', { error: (error as Error).name });
    throw new HttpError(422, 'We could not read this PDF. Try another file or paste the text.');
  }

  const clean = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (clean.length < 80) {
    throw new HttpError(422, 'We found almost no text in this PDF. Is it a scanned document?');
  }
  return clean.slice(0, MAX_BRIEF_CHARS);
}
