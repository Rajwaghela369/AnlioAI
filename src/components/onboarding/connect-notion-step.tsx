'use client';

import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import type { ConnectNotionView, NotionDraft } from '@/lib/onboarding/notion-types';

type Props = { view: ConnectNotionView };

function isNotionDraft(value: unknown): value is NotionDraft {
  if (typeof value !== 'object' || value === null) return false;
  if (
    !('workspaceName' in value) ||
    !('pageId' in value) ||
    !('pageTitle' in value) ||
    !('pageUrl' in value) ||
    !('connectedAt' in value)
  ) {
    return false;
  }
  return (
    typeof value.workspaceName === 'string' &&
    typeof value.pageId === 'string' &&
    typeof value.pageTitle === 'string' &&
    typeof value.pageUrl === 'string' &&
    typeof value.connectedAt === 'string'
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

export function ConnectNotionStep({ view }: Props) {
  const [draft, setDraft] = useState<NotionDraft | null>(view.draft);
  const [token, setToken] = useState('');
  const [pageUrl, setPageUrl] = useState('');
  const [connectError, setConnectError] = useState('');
  const [continueError, setContinueError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [continuing, setContinuing] = useState(false);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    setConnectError('');
    setConnecting(true);
    try {
      const response = await fetch('/api/onboarding/notion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, pageUrl }),
      });
      if (!response.ok) {
        setConnectError(
          await responseError(
            response,
            'We could not connect to Notion. Check your details and try again.',
          ),
        );
        return;
      }
      const result: unknown = await response.json();
      if (!isNotionDraft(result)) {
        setConnectError('Notion returned an unexpected response. Try again.');
        return;
      }
      setDraft(result);
      setToken('');
    } catch {
      setConnectError('We could not reach Notion. Check your connection and try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function continueSetup() {
    setContinueError('');
    setContinuing(true);
    try {
      const response = await fetch('/api/onboarding/notion/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        setContinueError(
          await responseError(response, 'We could not continue with Notion. Try again.'),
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

  function connectDifferentNotion() {
    setDraft(null);
    setToken('');
    setConnectError('');
    setContinueError('');
  }

  return (
    <Card className="mx-auto w-full max-w-3xl">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Connect Notion</CardTitle>
        <CardDescription>
          Your team handles requests the AI must not decide alone, such as refunds and approvals, in
          its own Notion. We only work inside the page you share, so everything else stays invisible
          to us.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {!draft ? (
          <>
            <section className="space-y-3 rounded-lg border bg-muted/40 p-4">
              <h2 className="font-medium">How to connect</h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                <li>In Notion create a page for your back office, e.g. “Anlio back office”.</li>
                <li>
                  Go to notion.so/profile/integrations → New integration → type Internal, pick your
                  workspace.
                </li>
                <li>
                  Under Capabilities turn on Read, Update and Insert content; save and copy the
                  Internal Integration Secret (starts with <code>ntn_</code>).
                </li>
                <li>Open your page → ••• (top right) → Connections → add your integration.</li>
                <li>Copy the page link (Share → Copy link) and paste both below.</li>
              </ol>
            </section>

            <Separator />

            <form className="space-y-4" onSubmit={connect}>
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="notion-secret">
                  Integration secret
                </label>
                <Input
                  id="notion-secret"
                  autoComplete="off"
                  placeholder="ntn_…"
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="notion-page-link">
                  Page link
                </label>
                <Input
                  id="notion-page-link"
                  placeholder="https://www.notion.so/…"
                  value={pageUrl}
                  onChange={(event) => setPageUrl(event.target.value)}
                />
              </div>
              <Button disabled={connecting} type="submit">
                {connecting ? 'Checking your Notion…' : 'Connect'}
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
                <p className="font-medium">Connected to {draft.workspaceName}</p>
                <p className="mt-1 text-sm text-green-800 dark:text-green-200">
                  Back office page:{' '}
                  <a
                    className="underline underline-offset-2"
                    href={draft.pageUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {draft.pageTitle}
                  </a>
                </p>
                <p className="mt-1 text-sm text-green-800 dark:text-green-200">
                  We only work inside this page.
                </p>
              </div>
            </div>
            {continueError ? (
              <Alert variant="destructive">
                <AlertDescription>{continueError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <Button type="button" variant="outline" onClick={connectDifferentNotion}>
                Connect a different Notion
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
