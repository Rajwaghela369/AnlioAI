import { NextResponse } from 'next/server';
import { logger } from '@/lib/logging/logger';

/** An error whose message is safe to show the user. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/** Runs a route body: HttpErrors become `{ error }`, anything else is logged and becomes a 500. */
export async function handleRoute(event: string, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof HttpError) return jsonError(error.status, error.message);
    logger.error(event, { error: (error as Error).name, message: (error as Error).message });
    return jsonError(500, 'Something went wrong on our side. Please try again.');
  }
}

/** Parses a JSON body, or throws a 400. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'The request body is not valid JSON.');
  }
}
