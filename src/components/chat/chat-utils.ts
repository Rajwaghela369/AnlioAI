import type { ChatMessage } from '@/lib/chat/store';

export async function responseError(response: Response, fallback: string) {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const error = body.error;
      if (typeof error === 'string' && error) return error;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export function addMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const seen = new Set(current.map((message) => message.id));
  return [...current, ...incoming.filter((message) => !seen.has(message.id))];
}
