'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { HomeRule, HomeView } from '@/lib/home/types';

type Props = { view: HomeView };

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

function sortedRules(rules: HomeRule[]): HomeRule[] {
  return [...rules].sort((a, b) => Number(b.active) - Number(a.active));
}

export function RulesCard({ view }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const activeCount = view.rules?.filter((rule) => rule.active).length ?? 0;

  async function addPriority() {
    setError('');
    setPending(true);

    try {
      const response = await fetch('/api/back-office/priority', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not add the field. Try again.'));
        return;
      }

      router.refresh();
    } catch {
      setError('We could not reach Anlio AI. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <Card>
        <CardHeader className="gap-2">
          <CardTitle>Your rules</CardTitle>
          <CardDescription>
            Your agent reads these live from Notion → Decision Rules. A person always handles
            refunds and other actions; your rules decide who, and when it is urgent.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {view.rules === null ? (
            <Alert variant="destructive">
              <AlertDescription>{view.rulesError}</AlertDescription>
            </Alert>
          ) : view.rules.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No rules yet. Add rules as plain sentences in Notion.
            </p>
          ) : (
            <ul className="space-y-3">
              {sortedRules(view.rules).map((rule, index) => (
                <li
                  className="flex items-start justify-between gap-4 text-sm"
                  key={`${rule.text}-${index}`}
                >
                  <div className="min-w-0 space-y-1">
                    <p>{rule.text}</p>
                    {rule.approver ? (
                      <p className="text-muted-foreground">→ {rule.approver}</p>
                    ) : null}
                  </div>
                  <Badge
                    className={rule.active ? undefined : 'text-muted-foreground'}
                    variant={rule.active ? 'secondary' : 'outline'}
                  >
                    {rule.active ? 'active' : 'off'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
        <CardFooter className="justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            {view.rules === null
              ? 'Rules unavailable'
              : `${activeCount} active ${activeCount === 1 ? 'rule' : 'rules'}`}
          </p>
          <a
            className="text-sm underline-offset-4 hover:underline"
            href={view.rulesUrl}
            rel="noreferrer"
            target="_blank"
          >
            Edit in Notion
          </a>
        </CardFooter>
      </Card>

      {!view.hasPriority ? (
        <Card>
          <CardHeader className="gap-2">
            <CardTitle>Urgent requests</CardTitle>
            <CardDescription>
              Add a Priority field (Urgent / Normal) to your Requests in Notion so your team can
              sort urgent cases first. Nothing else in your Notion changes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button disabled={pending} onClick={addPriority} type="button">
              {pending ? 'Adding…' : 'Add Priority field'}
            </Button>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="px-1 text-sm text-muted-foreground">
        <a
          className="underline-offset-4 hover:underline"
          href={view.requestsUrl}
          rel="noreferrer"
          target="_blank"
        >
          Requests in Notion
        </a>
      </div>
    </div>
  );
}
