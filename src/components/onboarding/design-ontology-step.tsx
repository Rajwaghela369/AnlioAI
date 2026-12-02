'use client';

import { useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { OntologyDiagram } from './ontology-diagram';
import { ontologySchema, type Field, type Ontology } from '@/lib/ontology/schema';
import type { DesignOntologyView, OntologyDraft } from '@/lib/onboarding/ontology-types';

type Props = { view: DesignOntologyView };

export function DesignOntologyStep({ view }: Props) {
  const [draft, setDraft] = useState<OntologyDraft | null>(view.draft);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function createDraft() {
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/onboarding/ontology/draft', { method: 'POST' });
      if (!response.ok) {
        setError(
          await responseError(response, 'We could not create the ontology draft. Try again.'),
        );
        return;
      }
      const parsed = parseDraft(await response.json());
      if (!parsed) {
        setError('The ontology service returned an unexpected draft. Try again.');
        return;
      }
      setDraft(parsed);
      setSelected('');
    } catch {
      setError('We could not reach the ontology service. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  async function continueSetup() {
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/onboarding/ontology/continue', { method: 'POST' });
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
      setPending(false);
    }
  }

  const selectedType = draft?.ontology.types.find((type) => type.name === selected);

  return (
    <Card className="mx-auto w-full">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Design the ontology</CardTitle>
        <CardDescription>
          This is the map of your business that your support brain and back office will use. We
          built it from your database and your description.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!draft ? (
          <div className="rounded-lg border border-dashed p-10 text-center">
            <p className="font-medium">Your business map is ready to be drafted.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              We will read the connected database and turn it into a first ontology.
            </p>
            <Button className="mt-6" type="button" onClick={createDraft} disabled={pending}>
              {pending
                ? 'Reading your database and drafting… up to 30 seconds'
                : 'Create the first draft'}
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-lg border bg-muted/20 px-4 py-3">
              <div className="font-medium">{draft.ontology.business.name}</div>
              <p className="mt-1 text-sm text-muted-foreground">
                {draft.ontology.business.description}
              </p>
            </div>
            <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
              <OntologyDiagram
                ontology={draft.ontology}
                selected={selected}
                onSelect={setSelected}
              />
              <OntologyDetails ontology={draft.ontology} selectedType={selectedType} />
            </div>
            {draft.issues.length ? (
              <Alert variant="destructive">
                <AlertTitle>Fix these before continuing</AlertTitle>
                <AlertDescription>
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    {draft.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-sm text-emerald-700">The map checks out.</p>
            )}
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (window.confirm('Replace the current draft?')) void createDraft();
                }}
                disabled={pending}
              >
                {pending
                  ? 'Reading your database and drafting… up to 30 seconds'
                  : 'Recreate draft'}
              </Button>
              <Button
                type="button"
                onClick={continueSetup}
                disabled={Boolean(draft.issues.length) || pending}
              >
                {pending ? 'Saving…' : 'Continue'}
              </Button>
            </div>
          </>
        )}
        {!draft && error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}

function OntologyDetails({
  ontology,
  selectedType,
}: {
  ontology: Ontology;
  selectedType?: Ontology['types'][number];
}) {
  if (!selectedType) {
    return (
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-base">About this map</CardTitle>
          <CardDescription>Select a type to inspect its fields.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="space-y-2">
            <p className="font-medium">Legend</p>
            <p className="text-muted-foreground">Badges show the role each type plays.</p>
            <p>🔒 Personal — masked in traces and reports</p>
            <p>⛔ Sensitive — never read</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Count label="Types" value={ontology.types.length} />
            <Count label="Relations" value={ontology.relations.length} />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="h-fit">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">{selectedType.name}</CardTitle>
            <CardDescription className="mt-1">{selectedType.description}</CardDescription>
          </div>
          {selectedType.role ? <Badge variant="secondary">{selectedType.role}</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <Detail label="Table" value={selectedType.table} mono />
          <Detail label="Key" value={selectedType.key} mono />
          <Detail label="Display key" value={selectedType.displayKey ?? selectedType.key} mono />
          <Detail label="Date column" value={selectedType.dateColumn ?? 'Not set'} mono />
        </dl>
        <div className="space-y-2">
          <p className="font-medium">Fields</p>
          <div className="divide-y rounded-md border">
            {selectedType.fields.map((field) => (
              <DetailField field={field} key={field.name} />
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xl font-medium">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? 'font-mono text-xs' : ''}>{value}</dd>
    </>
  );
}

function DetailField({ field }: { field: Field }) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2">
      <div>
        <p>{field.name}</p>
        <p className="font-mono text-[10px] text-muted-foreground">{field.type}</p>
      </div>
      <span className="shrink-0 text-right text-xs">
        {field.privacy === 'personal'
          ? '🔒 Personal'
          : field.privacy === 'sensitive'
            ? '⛔ Sensitive'
            : 'Normal'}
      </span>
    </div>
  );
}

function parseDraft(value: unknown): OntologyDraft | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('ontology' in value) ||
    !('issues' in value)
  ) {
    return null;
  }
  const parsedOntology = ontologySchema.safeParse(value.ontology);
  if (
    !parsedOntology.success ||
    !Array.isArray(value.issues) ||
    !value.issues.every((issue) => typeof issue === 'string')
  ) {
    return null;
  }
  return {
    ontology: parsedOntology.data,
    issues: value.issues,
    createdAt: 'createdAt' in value && typeof value.createdAt === 'string' ? value.createdAt : '',
  };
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
