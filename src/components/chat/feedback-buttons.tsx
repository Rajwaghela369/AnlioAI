'use client';

import { useState } from 'react';
import type { Rating } from '@/lib/chat/store';
import { cn } from 'cn';

const REASONS = [
  { value: 'wrong_info', label: 'Wrong information' },
  { value: 'not_answered', label: "Didn't answer my question" },
  { value: 'not_helpful', label: 'Not helpful' },
  { value: 'tone_or_language', label: 'Tone or language' },
  { value: 'other', label: 'Something else' },
] as const;

type Props = {
  conversationId: string;
  messageId: string;
  rating: Rating | null;
  onRated: (rating: Rating) => void;
};

export function FeedbackButtons({ conversationId, messageId, rating, onRated }: Props) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function send(next: Rating, body: Record<string, string> = {}) {
    setPending(true);
    setError('');
    try {
      const response = await fetch(
        `/api/chat/conversations/${conversationId}/messages/${messageId}/feedback`,
        {
          body: JSON.stringify({ rating: next, ...body }),
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? 'We could not save your feedback.');
      }
      onRated(next);
      setAsking(false);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setPending(false);
    }
  }

  function sendDown() {
    void send('down', {
      reason: reason || 'other',
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  return (
    <div className="mt-1 space-y-2 pl-1 text-xs text-muted-foreground">
      <div className="flex items-center gap-1">
        <button
          aria-label="Helpful"
          className={cn(
            'rounded-md px-1.5 py-0.5 hover:bg-muted',
            rating === 'up' && 'bg-emerald-500/15 text-foreground',
          )}
          disabled={pending}
          onClick={() => void send('up')}
          type="button"
        >
          👍
        </button>
        <button
          aria-label="Not helpful"
          className={cn(
            'rounded-md px-1.5 py-0.5 hover:bg-muted',
            (rating === 'down' || asking) && 'bg-red-500/15 text-foreground',
          )}
          disabled={pending}
          onClick={() => setAsking((open) => !open)}
          type="button"
        >
          👎
        </button>
        {rating && !asking ? <span>Thanks for the feedback.</span> : null}
        {pending ? <span>Saving…</span> : null}
      </div>
      {asking ? (
        <div className="w-fit max-w-sm space-y-2 rounded-lg border bg-background p-3">
          <p className="font-medium text-foreground">What went wrong?</p>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map((option) => (
              <button
                className={cn(
                  'rounded-full border px-2.5 py-1 hover:bg-muted',
                  reason === option.value && 'border-foreground text-foreground',
                )}
                key={option.value}
                onClick={() => setReason(option.value)}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          <input
            className="w-full rounded-md border bg-background px-2 py-1.5 text-foreground"
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Anything else? (optional)"
            value={note}
          />
          <div className="flex justify-end gap-2">
            <button
              className="rounded-md px-2 py-1 hover:bg-muted"
              disabled={pending}
              onClick={() => setAsking(false)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="rounded-md bg-primary px-2.5 py-1 text-primary-foreground disabled:opacity-60"
              disabled={pending}
              onClick={sendDown}
              type="button"
            >
              {pending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-destructive">{error}</p> : null}
    </div>
  );
}
