'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  supabaseDraftSchema,
  type ColumnFlag,
  type ConnectSupabaseView,
  type SupabaseDraft,
} from '@/lib/onboarding/supabase-types';

type Props = { view: ConnectSupabaseView };

function flagsFromDraft(draft: SupabaseDraft | null): Record<string, ColumnFlag> {
  if (!draft) return {};
  return Object.fromEntries(
    draft.tables.flatMap((table) =>
      table.columns.map((column) => [`${table.name}.${column.name}`, column.flag]),
    ),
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

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  } catch {
    toast.error(`Could not copy the ${label.toLowerCase()}.`);
  }
}

export function ConnectSupabaseStep({ view }: Props) {
  const [draft, setDraft] = useState<SupabaseDraft | null>(view.draft);
  const [flags, setFlags] = useState<Record<string, ColumnFlag>>(() => flagsFromDraft(view.draft));
  const [connectionString, setConnectionString] = useState('');
  const [showConnectionString, setShowConnectionString] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [continueError, setContinueError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [continuing, setContinuing] = useState(false);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (!connectionString.trim()) {
      setConnectError('Paste the connection string');
      return;
    }
    setConnectError('');
    setConnecting(true);
    try {
      const response = await fetch('/api/onboarding/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionString }),
      });
      if (!response.ok) {
        setConnectError(
          await responseError(response, 'We could not connect to Supabase. Try again.'),
        );
        return;
      }
      const result = supabaseDraftSchema.safeParse(await response.json());
      if (!result.success) {
        setConnectError('Supabase returned an unexpected response. Try again.');
        return;
      }
      setDraft(result.data);
      setFlags(flagsFromDraft(result.data));
    } catch {
      setConnectError('We could not reach Supabase. Check your connection and try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function continueSetup() {
    setContinueError('');
    setContinuing(true);
    try {
      const response = await fetch('/api/onboarding/supabase/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flags }),
      });
      if (!response.ok) {
        setContinueError(
          await responseError(response, 'We could not save these choices. Try again.'),
        );
        return;
      }
      const body: unknown = await response.json();
      if (
        typeof body !== 'object' ||
        body === null ||
        !('next' in body) ||
        typeof body.next !== 'string' ||
        body.next.length === 0
      ) {
        setContinueError('We could not find the next onboarding step. Try again.');
        return;
      }
      window.location.assign(body.next);
    } catch {
      setContinueError('We could not save these choices. Check your connection and try again.');
    } finally {
      setContinuing(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-3xl">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Connect Supabase</CardTitle>
        <CardDescription>
          Give Anlio AI a read-only view of the business data your support agent will learn from.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <section className="space-y-4">
          <div>
            <h2 className="font-medium">1. Create a read-only user</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              We only read your data and never write to it. You can remove this user’s access any
              time.
            </p>
          </div>
          <div className="relative rounded-lg bg-muted p-4">
            <pre className="overflow-x-auto whitespace-pre-wrap pr-16 text-xs leading-relaxed">
              <code>{view.script}</code>
            </pre>
            <Button
              className="absolute top-3 right-3"
              size="sm"
              variant="outline"
              onClick={() => copyText(view.script, 'script')}
            >
              Copy
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Run it in Supabase → SQL Editor.</p>
        </section>

        <Separator />

        <section className="space-y-4">
          <div>
            <h2 className="font-medium">2. Paste the connection string</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              In Supabase, open Connect → Session or Transaction pooler URI. Replace the user with{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                anlio_readonly.&lt;your-project-ref&gt;
              </code>{' '}
              and the password with the one from the script.
            </p>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <code className="text-sm">{view.password}</code>
            <Button size="sm" variant="outline" onClick={() => copyText(view.password, 'password')}>
              Copy
            </Button>
          </div>
          <form className="space-y-3" onSubmit={connect}>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  aria-label="Supabase connection string"
                  autoComplete="off"
                  placeholder="postgresql://..."
                  type={showConnectionString ? 'text' : 'password'}
                  value={connectionString}
                  onChange={(event) => setConnectionString(event.target.value)}
                />
                <Button
                  className="absolute top-0 right-0"
                  size="sm"
                  type="button"
                  variant="ghost"
                  onClick={() => setShowConnectionString((shown) => !shown)}
                >
                  {showConnectionString ? 'Hide' : 'Show'}
                </Button>
              </div>
              <Button disabled={connecting} type="submit">
                {connecting ? 'Checking…' : 'Connect'}
              </Button>
            </div>
            {connectError ? (
              <Alert variant="destructive">
                <AlertDescription>{connectError}</AlertDescription>
              </Alert>
            ) : null}
          </form>
        </section>

        {connecting ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Skeleton className="size-2 rounded-full" />
            Checking the connection and discovering tables…
          </div>
        ) : null}

        {draft ? (
          <DraftSection
            draft={draft}
            flags={flags}
            error={continueError}
            pending={continuing}
            onFlagChange={(key, flag) => setFlags((current) => ({ ...current, [key]: flag }))}
            onContinue={continueSetup}
            onReset={() => {
              setDraft(null);
              setContinueError('');
            }}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

function DraftSection({
  draft,
  flags,
  error,
  pending,
  onFlagChange,
  onContinue,
  onReset,
}: {
  draft: SupabaseDraft;
  flags: Record<string, ColumnFlag>;
  error: string;
  pending: boolean;
  onFlagChange: (key: string, flag: ColumnFlag) => void;
  onContinue: () => Promise<void>;
  onReset: () => void;
}) {
  return (
    <section className="space-y-4">
      <Separator />
      <div>
        <h2 className="font-medium">3. We found {draft.tables.length} tables</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge variant="secondary">{draft.projectRef}</Badge>
          <Badge variant="outline">{draft.host}</Badge>
        </div>
      </div>
      {draft.warnings.map((warning) => (
        <Alert key={warning}>
          <AlertTitle>One thing to check</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ))}
      <div className="space-y-3">
        {draft.tables.map((table) => (
          <details className="rounded-lg border" key={table.name} open>
            <summary className="cursor-pointer list-none p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{table.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {table.comment ?? 'No comment'} · ~{table.rowEstimate} rows
                  </p>
                </div>
                <Badge variant="outline">
                  {
                    table.columns.filter(
                      (column) => flags[`${table.name}.${column.name}`] === 'personal',
                    ).length
                  }{' '}
                  personal ·{' '}
                  {
                    table.columns.filter(
                      (column) => flags[`${table.name}.${column.name}`] === 'sensitive',
                    ).length
                  }{' '}
                  sensitive
                </Badge>
              </div>
            </summary>
            <div className="space-y-2 border-t px-4 py-3">
              {table.columns.map((column) => {
                const key = `${table.name}.${column.name}`;
                const flag = flags[key] ?? column.flag;
                return (
                  <div
                    className="flex flex-col gap-2 py-1 sm:flex-row sm:items-center sm:justify-between"
                    key={key}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm">{column.name}</p>
                      <p className="text-xs text-muted-foreground">{column.dataType}</p>
                    </div>
                    <div
                      className="flex shrink-0 rounded-lg border p-0.5"
                      role="group"
                      aria-label={`Privacy for ${column.name}`}
                    >
                      {(['normal', 'personal', 'sensitive'] as const).map((option) => (
                        <button
                          className={`rounded-md px-2 py-1 text-xs transition-colors ${
                            flag === option
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:bg-muted'
                          }`}
                          key={option}
                          type="button"
                          aria-pressed={flag === option}
                          onClick={() => onFlagChange(key, option)}
                        >
                          {option[0].toUpperCase() + option.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Personal = masked in traces and reports. Sensitive = never read.
      </p>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" onClick={onReset}>
          Connect a different database
        </Button>
        <Button disabled={pending} onClick={onContinue}>
          {pending ? 'Saving…' : 'Continue'}
        </Button>
      </div>
    </section>
  );
}
