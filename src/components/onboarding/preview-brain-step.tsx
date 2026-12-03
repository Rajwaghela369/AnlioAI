'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  type BrainStatus,
  MAX_QUESTION_CHARS,
  type PreviewAnswer,
  type PreviewBrainView,
  type PreviewDraft,
  type PreviewVariant,
} from '@/lib/onboarding/preview-types';
import { Check, LoaderCircle } from 'lucide-react';

type Props = { view: PreviewBrainView };
type PendingAction = 'build' | 'ask' | 'choose' | 'continue' | null;

const BUILD_TIMEOUT_MS = 20 * 60 * 1000;

export function PreviewBrainStep({ view }: Props) {
  const [draft, setDraft] = useState<PreviewDraft | null>(view.draft);
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [now, setNow] = useState(0);

  const timedOut = hasTimedOut(draft?.startedAt, now);
  const building = draft?.status === 'building' && !timedOut;
  const pending = pendingAction !== null;
  const elapsed = useElapsed(draft?.startedAt, now);

  useEffect(() => {
    if (!building) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [building]);

  useEffect(() => {
    if (draft?.status !== 'building' || timedOut) {
      return;
    }
    let stopped = false;
    let timer: number | undefined;

    async function poll() {
      const next = await fetchDraft('/api/onboarding/preview/status');
      if (stopped) {
        return;
      }
      if (next.draft) {
        setDraft(next.draft);
        setError('');
      } else {
        setError('The preview status was unavailable. Try again.');
      }
      timer = window.setTimeout(() => void poll(), 5000);
    }

    timer = window.setTimeout(() => void poll(), 5000);
    return () => {
      stopped = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [draft?.status, draft?.startedAt, timedOut]);

  async function build() {
    setError('');
    setPendingAction('build');
    try {
      const response = await fetch('/api/onboarding/preview/build', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not build the preview. Try again.'));
        return;
      }
      const parsed = parseDraft(await response.json());
      if (!parsed) {
        setError('The preview service returned an unexpected response. Try again.');
        return;
      }
      setDraft(parsed);
      setNow(Date.now());
    } catch {
      setError('We could not reach the preview service. Check your connection and try again.');
    } finally {
      setPendingAction(null);
    }
  }

  async function ask() {
    const value = question.trim();
    if (!value) {
      setError('Write a question first.');
      return;
    }
    setError('');
    setPendingAction('ask');
    try {
      const response = await fetch('/api/onboarding/preview/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: value }),
      });
      if (!response.ok) {
        setError(await responseError(response, 'The brains could not answer. Try again.'));
        return;
      }
      const parsed = parseDraft(await response.json());
      if (!parsed) {
        setError('The preview service returned an unexpected answer. Try again.');
        return;
      }
      setDraft(parsed);
      setQuestion('');
    } catch {
      setError('We could not reach the preview service. Check your connection and try again.');
    } finally {
      setPendingAction(null);
    }
  }

  async function choose(choice: PreviewVariant) {
    setError('');
    setPendingAction('choose');
    try {
      const response = await fetch('/api/onboarding/preview/choose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice }),
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not save your choice. Try again.'));
        return;
      }
      const parsed = parseDraft(await response.json());
      if (!parsed) {
        setError('The preview service returned an unexpected choice. Try again.');
        return;
      }
      setDraft(parsed);
    } catch {
      setError('We could not reach the preview service. Check your connection and try again.');
    } finally {
      setPendingAction(null);
    }
  }

  async function continueSetup() {
    setError('');
    setPendingAction('continue');
    try {
      const response = await fetch('/api/onboarding/preview/continue', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not continue this step. Try again.'));
        return;
      }
      const body: unknown = await response.json();
      if (!isNextResponse(body)) {
        setError('We could not find the next onboarding step. Try again.');
        return;
      }
      window.location.assign(body.next);
    } catch {
      setError('We could not save this step. Check your connection and try again.');
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <Card className="mx-auto w-full">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Preview the brain</CardTitle>
        <CardDescription>
          Before we build your real support brain, you can compare two small test brains. Ask them
          the same questions and choose the one that understands your business better.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {!draft || draft.status === 'failed' ? (
          <BuildPrompt draft={draft} pending={pending} onBuild={() => void build()} />
        ) : draft.status === 'building' ? (
          <BuildingView
            draft={draft}
            elapsed={elapsed}
            timedOut={timedOut}
            onBuild={() => void build()}
            pending={pending}
          />
        ) : (
          <ReadyView
            draft={draft}
            question={question}
            pending={pending}
            pendingAction={pendingAction}
            onQuestionChange={setQuestion}
            onAsk={() => void ask()}
            onChoose={(choice) => void choose(choice)}
            onRebuild={() => {
              if (window.confirm('Build the test brains again? This uses AI credits.')) {
                void build();
              }
            }}
            onContinue={() => void continueSetup()}
          />
        )}
      </CardContent>
    </Card>
  );
}

function BuildPrompt({
  draft,
  pending,
  onBuild,
}: {
  draft: PreviewDraft | null;
  pending: boolean;
  onBuild: () => void;
}) {
  return (
    <div className="space-y-4 rounded-lg border border-dashed p-6">
      {draft?.status === 'failed' ? (
        <Alert variant="destructive">
          <AlertTitle>Preview build failed</AlertTitle>
          <AlertDescription>
            {draft.error ?? 'The preview build failed. Try again.'}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>
          We will use about 20 sample records to make two temporary test brains: Default, which
          guesses the structure, and Your map, which follows the map you designed.
        </p>
        <p>
          Building takes 2–5 minutes. Personal and sensitive fields are left out, and the test
          brains are deleted when you continue.
        </p>
      </div>
      <Button type="button" onClick={onBuild} disabled={pending}>
        {pending
          ? 'Starting the preview…'
          : draft?.status === 'failed'
            ? 'Try again'
            : 'Build a preview brain'}
      </Button>
    </div>
  );
}

function BuildingView({
  draft,
  elapsed,
  timedOut,
  onBuild,
  pending,
}: {
  draft: PreviewDraft;
  elapsed: string;
  timedOut: boolean;
  onBuild: () => void;
  pending: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border p-4">
        {(['default', 'compiled'] as const).map((variant) => (
          <BrainRow
            key={variant}
            label={variant === 'default' ? 'Default' : 'Your map'}
            status={draft.brains[variant]}
          />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Elapsed time: {elapsed}</p>
      <p className="text-sm text-muted-foreground">
        You can leave this page; the build keeps going.
      </p>
      {timedOut ? (
        <Alert>
          <AlertTitle>This is taking longer than expected.</AlertTitle>
          <AlertDescription>Check back later, or try building the preview again.</AlertDescription>
        </Alert>
      ) : null}
      {timedOut ? (
        <Button type="button" variant="outline" onClick={onBuild} disabled={pending}>
          {pending ? 'Starting the preview…' : 'Try again'}
        </Button>
      ) : null}
    </div>
  );
}

function BrainRow({ label, status }: { label: string; status: BrainStatus }) {
  const ready = status === 'ready';
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-muted/30 px-3 py-2 text-sm">
      <span className="font-medium">{label}</span>
      <span className="flex items-center gap-2 text-muted-foreground">
        {ready ? <Check className="text-emerald-600" /> : <LoaderCircle className="animate-spin" />}
        {status}
      </span>
    </div>
  );
}

function ReadyView({
  draft,
  question,
  pending,
  pendingAction,
  onQuestionChange,
  onAsk,
  onChoose,
  onRebuild,
  onContinue,
}: {
  draft: PreviewDraft;
  question: string;
  pending: boolean;
  pendingAction: PendingAction;
  onQuestionChange: (value: string) => void;
  onAsk: () => void;
  onChoose: (choice: PreviewVariant) => void;
  onRebuild: () => void;
  onContinue: () => void;
}) {
  const answers = useMemo(() => [...draft.answers].reverse(), [draft.answers]);
  const hasAnswers = answers.length > 0;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={question}
            maxLength={MAX_QUESTION_CHARS}
            placeholder="Ask both brains a question"
            onChange={(event) => onQuestionChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onAsk();
              }
            }}
            disabled={pending}
          />
          <Button type="button" onClick={onAsk} disabled={pending || !question.trim()}>
            {pending ? 'Asking both brains… up to a minute' : 'Ask'}
          </Button>
        </div>
        {draft.examples.length ? (
          <div className="flex flex-wrap gap-2">
            {draft.examples.map((example) => (
              <button
                className="rounded-full border px-3 py-1 text-left text-xs hover:bg-muted"
                key={example}
                type="button"
                onClick={() => onQuestionChange(example)}
              >
                {example}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {answers.length ? (
        <div className="space-y-4">
          {answers.map((answer) => (
            <AnswerPair answer={answer} key={`${answer.at}-${answer.question}`} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Ask a question to compare the two brains.</p>
      )}
      <div className="space-y-3 border-t pt-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant={draft.choice === 'default' ? 'default' : 'outline'}
            onClick={() => onChoose('default')}
            disabled={!hasAnswers || pending}
          >
            Default is better
          </Button>
          <Button
            type="button"
            variant={draft.choice === 'compiled' ? 'default' : 'outline'}
            onClick={() => onChoose('compiled')}
            disabled={!hasAnswers || pending}
          >
            Your map is better
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Not sure? Your map is usually better for questions about one customer.
        </p>
      </div>
      <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:justify-between">
        <Button type="button" variant="outline" onClick={onRebuild} disabled={pending}>
          Rebuild preview
        </Button>
        <Button type="button" onClick={onContinue} disabled={!draft.choice || pending}>
          {pendingAction === 'continue' ? 'Cleaning up the test brains…' : 'Continue'}
        </Button>
      </div>
    </div>
  );
}

function AnswerPair({ answer }: { answer: PreviewAnswer }) {
  return (
    <div className="space-y-3">
      <p className="font-medium">{answer.question}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <AnswerCard title="Default" answer={answer.default} />
        <AnswerCard title="Your map" answer={answer.compiled} />
      </div>
    </div>
  );
}

function AnswerCard({ title, answer }: { title: string; answer: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap text-sm">{answer}</div>
      </CardContent>
    </Card>
  );
}

function useElapsed(startedAt: string | undefined, now: number) {
  if (!startedAt) {
    return '0 seconds';
  }
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) {
    return 'unknown';
  }
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function hasTimedOut(startedAt: string | undefined, now: number) {
  if (!startedAt || now === 0) {
    return false;
  }
  const start = Date.parse(startedAt);
  return Number.isFinite(start) && now - start >= BUILD_TIMEOUT_MS;
}

function parseDraft(value: unknown): PreviewDraft | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const draft = value as Record<string, unknown>;
  if (
    !isDraftStatus(draft.status) ||
    typeof draft.startedAt !== 'string' ||
    typeof draft.records !== 'number' ||
    !isBrains(draft.brains) ||
    !isStringArray(draft.examples) ||
    !isAnswers(draft.answers)
  ) {
    return null;
  }
  if (draft.finishedAt !== undefined && typeof draft.finishedAt !== 'string') {
    return null;
  }
  if (draft.error !== undefined && typeof draft.error !== 'string') {
    return null;
  }
  if (draft.choice !== undefined && draft.choice !== 'default' && draft.choice !== 'compiled') {
    return null;
  }
  return draft as PreviewDraft;
}

function isDraftStatus(value: unknown): value is PreviewDraft['status'] {
  return value === 'building' || value === 'ready' || value === 'failed';
}

function isBrains(value: unknown): value is PreviewDraft['brains'] {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const brains = value as Record<string, unknown>;
  return isBrainStatus(brains.default) && isBrainStatus(brains.compiled);
}

function isBrainStatus(value: unknown): value is BrainStatus {
  return (
    value === 'pending' ||
    value === 'adding' ||
    value === 'building' ||
    value === 'ready' ||
    value === 'failed'
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isAnswers(value: unknown): value is PreviewAnswer[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        'question' in item &&
        typeof item.question === 'string' &&
        'default' in item &&
        typeof item.default === 'string' &&
        'compiled' in item &&
        typeof item.compiled === 'string' &&
        'at' in item &&
        typeof item.at === 'string',
    )
  );
}

async function fetchDraft(url: string): Promise<{ draft: PreviewDraft | null }> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return { draft: null };
    }
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null || !('draft' in body)) {
      return { draft: null };
    }
    return { draft: body.draft === null ? null : parseDraft(body.draft) };
  } catch {
    return { draft: null };
  }
}

function isNextResponse(value: unknown): value is { next: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'next' in value &&
    typeof value.next === 'string' &&
    value.next.length > 0
  );
}

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string' &&
      body.error
    ) {
      return body.error;
    }
  } catch {
    return fallback;
  }
  return fallback;
}
