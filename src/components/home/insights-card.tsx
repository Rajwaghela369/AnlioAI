'use client';

import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { HomeView } from '@/lib/home/types';

type Report = NonNullable<HomeView['lastReport']>;

export function InsightsCard({ view }: { view: HomeView }) {
  const [report, setReport] = useState<Report | null>(view.lastReport);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function writeReport() {
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/back-office/insights', { method: 'POST' });
      const body = (await response.json().catch(() => ({}))) as Partial<Report> & {
        error?: string;
      };
      if (!response.ok || !body.url || !body.createdAt) {
        throw new Error(body.error ?? 'We could not write the report. Please try again.');
      }
      setReport({ url: body.url, createdAt: body.createdAt });
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? 'We could not reach Anlio AI. Check your connection and try again.'
          : (reason as Error).message,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mt-8">
      <CardHeader>
        <CardTitle>Insights</CardTitle>
        <CardDescription>
          Every Monday the Insights Analyst reads the week&apos;s chats and requests and writes a
          short report to your Notion: what customers ask, where rules decided, what to improve.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {report ? (
          <p>
            Latest report: {new Date(report.createdAt).toLocaleString()}.{' '}
            <a
              className="font-medium underline underline-offset-4"
              href={report.url}
              rel="noreferrer"
              target="_blank"
            >
              Open in Notion
            </a>
          </p>
        ) : (
          <p className="text-muted-foreground">No report yet.</p>
        )}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="gap-3">
        <Button disabled={pending} onClick={() => void writeReport()} type="button">
          {pending ? 'Writing the report… (about 30 s)' : 'Write this week’s report now'}
        </Button>
        <a
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          href={view.reportsUrl}
          rel="noreferrer"
          target="_blank"
        >
          All reports
        </a>
      </CardFooter>
    </Card>
  );
}
