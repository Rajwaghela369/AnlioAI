'use client';

import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import type { BrainDraft, ConnectBrainView } from '@/lib/onboarding/brain-types';

type Props = { view: ConnectBrainView };

function isBrainDraft(value: unknown): value is BrainDraft {
  if (typeof value !== 'object' || value === null) return false;
  if (!('host' in value) || !('connectedAt' in value) || !('datasets' in value)) return false;
  return (
    typeof value.host === 'string' &&
    typeof value.connectedAt === 'string' &&
    typeof value.datasets === 'number'
  );
}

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

function nextPath(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('next' in body)) return null;
  return typeof body.next === 'string' && body.next.length > 0 ? body.next : null;
}

export function ConnectBrainStep({ view }: Props) {
  const [draft, setDraft] = useState<BrainDraft | null>(view.draft);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [connectError, setConnectError] = useState('');
  const [continueError, setContinueError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [continuing, setContinuing] = useState(false);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    setConnectError('');
    setConnecting(true);
    try {
      const response = await fetch('/api/onboarding/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey }),
      });
      if (!response.ok) {
        setConnectError(
          await responseError(response, 'We could not connect to your brain. Try again.'),
        );
        return;
      }
      const result: unknown = await response.json();
      if (!isBrainDraft(result)) {
        setConnectError('Cognee returned an unexpected response. Try again.');
        return;
      }
      setDraft(result);
      setApiKey('');
    } catch {
      setConnectError('We could not reach Cognee. Check your connection and try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function continueSetup() {
    setContinueError('');
    setContinuing(true);
    try {
      const response = await fetch('/api/onboarding/brain/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        setContinueError(
          await responseError(response, 'We could not continue with this brain. Try again.'),
        );
        return;
      }
      const next = nextPath(await response.json());
      if (!next) {
        setContinueError('We could not find the next onboarding step. Try again.');
        return;
      }
      window.location.assign(next);
    } catch {
      setContinueError('We could not continue. Check your connection and try again.');
    } finally {
      setContinuing(false);
    }
  }

  function connectDifferentBrain() {
    setDraft(null);
    setApiKey('');
    setConnectError('');
    setContinueError('');
  }

  return (
    <Card className="mx-auto w-full max-w-3xl">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Connect your brain</CardTitle>
        <CardDescription>
          Your business keeps its AI brain in your own Cognee Cloud account. We only create and
          delete the datasets we create, so your other data is never touched.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {!draft ? (
          <>
            <section className="space-y-3 rounded-lg border bg-muted/40 p-4">
              <h2 className="font-medium">Where to find these</h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                <li>Sign in at platform.cognee.ai.</li>
                <li>Open Connect → API Keys.</li>
                <li>
                  Copy the “API base URL” (it looks like{' '}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">
                    https://tenant-….aws.cognee.ai
                  </code>
                  ) and create an API key.
                </li>
              </ol>
              <p className="text-sm text-muted-foreground">
                Use a Cognee workspace in the EU region.
              </p>
            </section>

            <Separator />

            <form className="space-y-4" onSubmit={connect}>
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="cognee-url">
                  Cognee Cloud URL
                </label>
                <Input
                  id="cognee-url"
                  placeholder="https://tenant-xxxx.aws.cognee.ai"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="cognee-api-key">
                  API key
                </label>
                <Input
                  id="cognee-api-key"
                  autoComplete="off"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                />
              </div>
              <Button disabled={connecting} type="submit">
                {connecting ? 'Checking your Cognee…' : 'Connect'}
              </Button>
              {connectError ? (
                <Alert variant="destructive">
                  <AlertDescription>{connectError}</AlertDescription>
                </Alert>
              ) : null}
            </form>
          </>
        ) : (
          <section className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-100">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
              <div>
                <p className="font-medium">Connected to {draft.host}</p>
                <p className="mt-1 text-sm text-green-800 dark:text-green-200">
                  {draft.datasets} existing datasets — we only touch the ones we create.
                </p>
              </div>
            </div>
            {continueError ? (
              <Alert variant="destructive">
                <AlertDescription>{continueError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <Button type="button" variant="outline" onClick={connectDifferentBrain}>
                Connect a different brain
              </Button>
              <Button disabled={continuing} onClick={continueSetup}>
                {continuing ? 'Saving…' : 'Continue'}
              </Button>
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
