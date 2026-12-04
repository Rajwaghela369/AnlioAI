'use client';

import { useEffect, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Undo2 } from 'lucide-react';
import { DesignerChat } from './designer-chat';
import { OntologyDiagram } from './ontology-diagram';
import { ontologySchema, type Field, type Ontology } from '@/lib/ontology/schema';
import {
  type ChatTurn,
  type DesignOntologyView,
  type OntologyDraft,
} from '@/lib/onboarding/ontology-types';

type Props = { view: DesignOntologyView };

export function DesignOntologyStep({ view }: Props) {
  const [draft, setDraft] = useState<OntologyDraft | null>(view.draft);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState<
    'create' | 'chat' | 'undo' | 'continue' | null
  >(null);
  const [errorScope, setErrorScope] = useState<'chat' | 'screen'>('screen');
  const [activeTab, setActiveTab] = useState<'chat' | 'details'>('chat');
  const [updated, setUpdated] = useState(false);
  const [liveText, setLiveText] = useState('');
  const [liveNotes, setLiveNotes] = useState<string[]>([]);

  const pending = pendingAction !== null;

  useEffect(() => {
    if (!updated) {
      return;
    }
    const timeout = window.setTimeout(() => setUpdated(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [updated]);

  async function createDraft() {
    setError('');
    setErrorScope('screen');
    setPendingAction('create');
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
      setPendingAction(null);
    }
  }

  async function continueSetup() {
    setError('');
    setErrorScope('screen');
    setPendingAction('continue');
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
      setPendingAction(null);
    }
  }

  async function sendChat(message: string): Promise<boolean> {
    setError('');
    setErrorScope('chat');
    setLiveText('');
    setLiveNotes([]);
    setPendingAction('chat');
    try {
      const response = await fetch('/api/onboarding/ontology/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      if (!response.ok) {
        setError(
          await responseError(response, 'The designer could not make that change. Try again.'),
        );
        return false;
      }

      if (!response.body) {
        setError('The designer returned an unexpected response. Try again.');
        return false;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;
      let streamError = false;

      const processLine = (line: string) => {
        if (!line.trim()) {
          return;
        }
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        if (typeof event !== 'object' || event === null || !('type' in event)) {
          return;
        }

        if (event.type === 'text' && 'text' in event && typeof event.text === 'string') {
          setLiveText((current) => current + event.text);
          return;
        }
        if (event.type === 'change' && 'note' in event && typeof event.note === 'string') {
          const note = event.note;
          setLiveNotes((current) => [...current, note]);
          return;
        }
        if (event.type === 'error' && 'error' in event && typeof event.error === 'string') {
          setError(event.error);
          streamError = true;
          return;
        }
        if (event.type !== 'done') {
          return;
        }

        const result = parseChatResponse(event);
        if (!result) {
          setError('The designer returned an unexpected response. Try again.');
          streamError = true;
          return;
        }
        setDraft(result.draft);
        setSelected('');
        setUpdated(result.changed);
        completed = true;
      };

      while (!completed && !streamError) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        lines.forEach(processLine);
      }
      if (!completed && !streamError) {
        processLine(buffer);
      }
      if (!completed && !streamError) {
        setError('The reply was cut off. Please send your message again.');
        streamError = true;
      }
      return completed && !streamError;
    } catch {
      setError('We could not reach the designer. Check your connection and try again.');
      return false;
    } finally {
      setLiveText('');
      setLiveNotes([]);
      setPendingAction(null);
    }
  }

  async function undo() {
    setError('');
    setErrorScope('screen');
    setPendingAction('undo');
    try {
      const response = await fetch('/api/onboarding/ontology/undo', { method: 'POST' });
      if (!response.ok) {
        setError(await responseError(response, 'We could not undo the last change. Try again.'));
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
      setPendingAction(null);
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
                onSelect={(name) => {
                  setSelected(name);
                  setActiveTab('details');
                }}
              />
              <div className="min-w-0">
                <div className="mb-3 grid grid-cols-2 rounded-lg border bg-muted/30 p-1">
                  {(['chat', 'details'] as const).map((tab) => (
                    <button
                      className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                        activeTab === tab
                          ? 'bg-background shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                    >
                      {tab === 'chat' ? 'Chat' : 'Details'}
                    </button>
                  ))}
                </div>
                {updated ? <Badge className="mb-3">Map updated</Badge> : null}
                {activeTab === 'chat' ? (
                  <DesignerChat
                    draft={draft}
                    pending={pending}
                    chatPending={pendingAction === 'chat'}
                    liveText={liveText}
                    liveNotes={liveNotes}
                    error={errorScope === 'chat' ? error : undefined}
                    onSend={sendChat}
                  />
                ) : (
                  <OntologyDetails ontology={draft.ontology} selectedType={selectedType} />
                )}
              </div>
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
            {error && errorScope === 'screen' ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (window.confirm('Replace the current draft?')) void createDraft();
                  }}
                  disabled={pending}
                >
                  {pendingAction === 'create'
                    ? 'Reading your database and drafting… up to 30 seconds'
                    : 'Recreate draft'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void undo()}
                  disabled={pending || draft.history.length === 0}
                >
                  <Undo2 />
                  Undo ({draft.history.length})
                </Button>
              </div>
              <Button
                type="button"
                onClick={continueSetup}
                disabled={Boolean(draft.issues.length) || pending}
              >
                {pendingAction === 'continue' ? 'Saving…' : 'Continue'}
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
    history: parseHistory(value),
    chat: parseChat(value),
  };
}

function parseHistory(value: object): Ontology[] {
  if (!('history' in value)) {
    return [];
  }
  if (!Array.isArray(value.history)) {
    return [];
  }
  const history = value.history.map((item) => ontologySchema.safeParse(item));
  return history.every((item) => item.success) ? history.map((item) => item.data) : [];
}

function parseChat(value: object): ChatTurn[] {
  if (!('chat' in value)) {
    return [];
  }
  if (!Array.isArray(value.chat)) {
    return [];
  }
  const chat = value.chat.filter(isChatTurn);
  return chat.length === value.chat.length ? chat : [];
}

function isChatTurn(value: unknown): value is ChatTurn {
  return (
    typeof value === 'object' &&
    value !== null &&
    'role' in value &&
    (value.role === 'owner' || value.role === 'designer') &&
    'text' in value &&
    typeof value.text === 'string' &&
    'at' in value &&
    typeof value.at === 'string'
  );
}

function parseChatResponse(
  value: unknown,
): { draft: OntologyDraft; reply: string; changed: boolean } | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('draft' in value) ||
    !('reply' in value) ||
    typeof value.reply !== 'string' ||
    !('changed' in value) ||
    typeof value.changed !== 'boolean'
  ) {
    return null;
  }
  const draft = parseDraft(value.draft);
  return draft ? { draft, reply: value.reply, changed: value.changed } : null;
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
