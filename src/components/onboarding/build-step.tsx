'use client';

import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import {
  MAX_QUESTION_CHARS,
  type BuildDraft,
  type BuildStage,
  type BuildView,
} from '@/lib/onboarding/build-types';

type Props = { view: BuildView };
type Answer = { id: number; question: string; answer: string; streaming: boolean };

const stages: { id: BuildStage; label: string; note?: string }[] = [
  { id: 'reading', label: 'Reading your data' },
  { id: 'adding', label: 'Adding records to your brain' },
  { id: 'building', label: 'Building the knowledge graph', note: 'This can take several minutes' },
];

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const error = body.error;
      if (typeof error === 'string' && error.length > 0) return error;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function isDraft(value: unknown): value is BuildDraft {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    'stage' in value &&
    'startedAt' in value &&
    'examples' in value
  );
}

function elapsed(startedAt: string | undefined, now: number) {
  if (!startedAt || now === 0) return '0s';
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

export function BuildStep({ view }: Props) {
  const [draft, setDraft] = useState<BuildDraft | null>(view.draft);
  const [error, setError] = useState('');
  const [now, setNow] = useState(0);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [asking, setAsking] = useState(false);
  const [goingLive, setGoingLive] = useState(false);

  const building = !draft || draft.status === 'building';

  useEffect(() => {
    if (building) {
      let active = true;
      const poll = async () => {
        try {
          const response = await fetch('/api/onboarding/build/status');
          if (!response.ok) {
            if (active)
              setError(await responseError(response, 'We could not check the build status.'));
            return;
          }
          const result: unknown = await response.json();
          if (active && (result === null || isDraft(result))) setDraft(result);
        } catch {
          if (active) setError('We could not reach the build service. We will keep trying.');
        }
      };
      void poll();
      const interval = window.setInterval(() => void poll(), 4000);
      return () => {
        active = false;
        window.clearInterval(interval);
      };
    }
  }, [building]);

  // Depends on `building`, not `draft`: each poll replaces draft and would reset the timer.
  useEffect(() => {
    if (!building) return;
    const tick = () => setNow(Date.now());
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [building]);

  async function retry() {
    setError('');
    try {
      const response = await fetch('/api/onboarding/build/retry', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not restart the build.'));
        return;
      }
      const result: unknown = await response.json();
      if (!isDraft(result)) {
        setError('The build service returned an unexpected response. Try again.');
        return;
      }
      setDraft(result);
    } catch {
      setError('We could not reach the build service. Try again.');
    }
  }

  async function ask() {
    const submitted = question.trim();
    if (!submitted || asking) return;
    setError('');
    setAsking(true);
    const id = Date.now();
    setAnswers((current) =>
      [{ id, question: submitted, answer: '', streaming: true }, ...current].slice(0, 10),
    );
    try {
      const response = await fetch('/api/onboarding/build/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: submitted }),
      });
      if (!response.ok) {
        setAnswers((current) => current.filter((answer) => answer.id !== id));
        setError(await responseError(response, 'We could not answer that question.'));
        return;
      }
      if (!response.body) {
        setAnswers((current) => current.filter((answer) => answer.id !== id));
        setError('The answer stream was empty. Try again.');
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      while (!done) {
        const result = await reader.read();
        done = result.done;
        const chunk = decoder.decode(result.value, { stream: !done });
        if (chunk)
          setAnswers((current) =>
            current.map((answer) =>
              answer.id === id ? { ...answer, answer: answer.answer + chunk } : answer,
            ),
          );
      }
      const finalChunk = decoder.decode();
      if (finalChunk)
        setAnswers((current) =>
          current.map((answer) =>
            answer.id === id ? { ...answer, answer: answer.answer + finalChunk } : answer,
          ),
        );
      setQuestion('');
    } catch {
      setAnswers((current) => current.filter((answer) => answer.id !== id));
      setError('We could not reach your brain. Try again.');
    } finally {
      setAnswers((current) =>
        current.map((answer) => (answer.id === id ? { ...answer, streaming: false } : answer)),
      );
      setAsking(false);
    }
  }

  async function goLive() {
    setError('');
    setGoingLive(true);
    try {
      const response = await fetch('/api/onboarding/build/go-live', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not finish onboarding.'));
        return;
      }
      const body: unknown = await response.json();
      if (
        typeof body !== 'object' ||
        body === null ||
        !('next' in body) ||
        typeof body.next !== 'string'
      ) {
        setError('We could not find the home page. Try again.');
        return;
      }
      window.location.assign(body.next);
    } catch {
      setError('We could not reach Anlio AI. Try again.');
    } finally {
      setGoingLive(false);
    }
  }

  const isBuilding = !draft || draft.status === 'building';
  const currentIndex =
    draft?.stage === 'ready'
      ? stages.length
      : stages.findIndex((stage) => stage.id === draft?.stage);

  return (
    <Card className="mx-auto w-full">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Build your brain</CardTitle>
        <CardDescription>
          We are turning your business data into a brain your support team can ask questions.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {isBuilding ? (
          <section className="space-y-5 rounded-lg border p-5">
            <div className="flex items-center justify-between text-sm">
              <span>Elapsed time</span>
              <span className="text-muted-foreground">{elapsed(draft?.startedAt, now)}</span>
            </div>
            <div className="space-y-4">
              {stages.map((stage, index) => {
                const done = Boolean(draft && (draft.stage === 'ready' || index < currentIndex));
                const current = !done && index === currentIndex;
                return (
                  <div className="flex gap-3" key={stage.id}>
                    <div className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border">
                      {done ? (
                        <Check className="size-3.5 text-green-600" />
                      ) : current ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : null}
                    </div>
                    <div>
                      <p className={current ? 'font-medium' : 'text-muted-foreground'}>
                        {stage.label}
                        {stage.id === 'adding' && draft?.pending && draft.pending > 0
                          ? ` (${draft.added ?? 0} of ${draft.pending})`
                          : ''}
                      </p>
                      {stage.note ? (
                        <p className="text-sm text-muted-foreground">{stage.note}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {draft?.status === 'failed' ? (
          <section className="space-y-3">
            <Alert variant="destructive">
              <AlertDescription>{draft.error ?? 'The build failed. Try again.'}</AlertDescription>
            </Alert>
            <Button onClick={retry}>Try again</Button>
            <p className="text-sm text-muted-foreground">
              Records already added are not added again.
            </p>
          </section>
        ) : null}

        {draft?.status === 'ready' ? (
          <>
            <section className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-100">
              <p className="font-medium">Your brain is ready: {draft.documents ?? 0} records</p>
              {draft.added !== undefined && draft.added !== draft.documents ? (
                <p className="mt-1 text-sm">{draft.added} new</p>
              ) : null}
            </section>
            <section className="space-y-4 rounded-lg border p-5">
              <div>
                <h2 className="font-medium">Ask your brain</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Ask about the real records you just connected.
                </p>
              </div>
              <Textarea
                maxLength={MAX_QUESTION_CHARS}
                placeholder="What should I know about…?"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  {question.length} / {MAX_QUESTION_CHARS}
                </span>
                <Button disabled={asking || !question.trim()} onClick={ask}>
                  {asking ? 'Thinking…' : 'Ask'}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {draft.examples.map((example) => (
                  <Button
                    key={example}
                    size="sm"
                    variant="outline"
                    onClick={() => setQuestion(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            </section>
            <div className="space-y-3">
              {answers.map((answer) => (
                <article className="rounded-lg border p-4" key={answer.id}>
                  <p className="font-medium">{answer.question}</p>
                  <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">
                    {answer.streaming && !answer.answer ? 'Thinking…' : answer.answer}
                  </p>
                </article>
              ))}
            </div>
            <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Going live finishes onboarding. Your data keeps syncing; people and rules are edited
                in Notion.
              </p>
              <Button disabled={goingLive} onClick={goLive}>
                {goingLive ? 'Going live…' : 'Go live'}
              </Button>
            </div>
          </>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}
