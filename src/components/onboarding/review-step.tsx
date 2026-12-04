'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ReviewView } from '@/lib/onboarding/review-types';

type Props = { view: ReviewView };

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

function EditLink({ step, label = 'Edit' }: { step: string; label?: string }) {
  return (
    <Link
      className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      href={`/onboarding/${step}`}
    >
      {label}
    </Link>
  );
}

function Section({
  title,
  step,
  children,
}: {
  title: string;
  step?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-medium">{title}</h2>
        {step ? <EditLink step={step} /> : null}
      </div>
      {children}
    </section>
  );
}

function ConnectionValue({
  label,
  value,
  href,
}: {
  label: string;
  value: string | null;
  href?: string;
}) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm">
        {value ? (
          href ? (
            <a
              className="underline underline-offset-2"
              href={href}
              rel="noreferrer"
              target="_blank"
            >
              {value}
            </a>
          ) : (
            value
          )
        ) : (
          <span className="text-muted-foreground">Not connected</span>
        )}
      </dd>
    </div>
  );
}

export function ReviewStep({ view }: Props) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function approve() {
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/onboarding/review/approve', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not start the build. Try again.'));
        return;
      }
      const next = nextPath(await response.json());
      if (!next) {
        setError('We could not find the build step. Try again.');
        return;
      }
      window.location.assign(next);
    } catch {
      setError('We could not reach Anlio AI. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  const ontology = view.ontology;
  const backOffice = view.backOffice;
  const brief = view.brief;

  return (
    <Card className="mx-auto w-full">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Review and approve</CardTitle>
        <CardDescription>
          Check everything once. Approving builds your brain from all your data; this is the step
          that uses AI credits.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Section title="Connections">
          <dl className="grid gap-4 sm:grid-cols-3">
            <ConnectionValue label="Supabase project" value={view.connections.supabase} />
            <ConnectionValue label="Cognee host" value={view.connections.cognee} />
            <ConnectionValue
              label="Notion page"
              value={view.connections.notion?.pageTitle ?? null}
              href={view.connections.notion?.pageUrl}
            />
          </dl>
          <div className="flex flex-wrap gap-4">
            <EditLink step="connect_supabase" label="Change Supabase" />
            <EditLink step="connect_brain" label="Change Cognee" />
            <EditLink step="connect_notion" label="Change Notion" />
          </div>
        </Section>

        <Section step="design_ontology" title="Your map">
          {ontology ? (
            <>
              <p className="text-sm text-muted-foreground">
                {plural(ontology.types.length, 'type', 'types')},{' '}
                {plural(ontology.relations.length, 'link', 'links')}
              </p>
              <div className="flex flex-wrap gap-2">
                {ontology.types.map((type) => (
                  <Badge key={type.name} variant="secondary">
                    {type.name}
                  </Badge>
                ))}
              </div>
              {ontology.relations.length > 0 ? (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {ontology.relations.map((relation) => (
                    <li key={`${relation.from}-${relation.name}`}>
                      {relation.from} {relation.name.replaceAll('_', ' ')} {relation.to}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Not ready yet.</p>
          )}
        </Section>

        <Section step="set_up_back_office" title="Back office">
          {backOffice ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {backOffice.parts.map((part) => (
                  <a
                    className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm hover:bg-muted/50"
                    href={part.url}
                    key={part.title}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <span>{part.title}</span>
                    <Badge variant="secondary">{part.created ? 'created' : 'yours'}</Badge>
                  </a>
                ))}
              </div>
              <a
                className="text-sm underline underline-offset-2"
                href={backOffice.reportsUrl}
                rel="noreferrer"
                target="_blank"
              >
                Reports
              </a>
              <p className="text-sm text-muted-foreground">
                {backOffice.staff} {backOffice.staff === 1 ? 'person' : 'people'},{' '}
                {backOffice.rules} {backOffice.rules === 1 ? 'rule' : 'rules'} in Notion
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Not ready yet.</p>
          )}
        </Section>

        <Section step="describe_business" title="Business">
          {brief ? (
            <div className="space-y-4 text-sm">
              <p>{brief.summary}</p>
              <ul className="list-disc space-y-1 pl-5">
                {brief.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
              <dl className="grid gap-3 sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Tone</dt>
                  <dd>{brief.pack.tone}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Greeting</dt>
                  <dd>{brief.pack.greeting}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Languages</dt>
                  <dd>{brief.pack.languages.join(', ')}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Not ready yet.</p>
          )}
        </Section>

        <Section title="Size">
          {view.size ? (
            <>
              <p className="text-sm">About {view.size.total} records will go into your brain</p>
              <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                {view.size.types.map((type) => (
                  <div key={type.name}>
                    {type.name}: {type.rows}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              We could not count your records just now; the build will still read all of them.
            </p>
          )}
        </Section>

        {view.missing.length > 0 ? (
          <Alert variant="destructive">
            <AlertTitle>Finish these steps before approving</AlertTitle>
            <AlertDescription>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {view.missing.map((item) => (
                  <li key={`${item.step}-${item.message}`}>
                    <Link href={`/onboarding/${item.step}`}>{item.message}</Link>
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex justify-end pt-2">
          <Button disabled={pending || view.missing.length > 0} onClick={approve}>
            {pending ? 'Starting the build…' : 'Approve and build'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}
