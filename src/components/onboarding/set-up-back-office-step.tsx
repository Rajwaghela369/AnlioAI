'use client';

import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  COMPATIBLE,
  CONTRACT,
  CONTRACT_KEYS,
  contractFields,
  REQUEST_TYPES,
  STATUSES,
  type ContractKey,
  type FieldKind,
} from '@/lib/backoffice/contract';
import {
  MAX_STAFF,
  type BackOfficeDraft,
  type DatabaseInfo,
  type MappingChoice,
  type MappingChoices,
  type SetUpBackOfficeView,
  type StaffMember,
} from '@/lib/onboarding/back-office-types';

type Props = { view: SetUpBackOfficeView };
type Phase = 'setup' | 'mapping' | 'done';
type StaffDraft = StaffMember;

const emptyChoice = (): MappingChoice => ({ databaseId: null, fields: {}, statuses: {} });

function emptyChoices(): MappingChoices {
  return Object.fromEntries(CONTRACT_KEYS.map((key) => [key, emptyChoice()])) as MappingChoices;
}

function emptyStaff(): StaffDraft {
  return { name: '', email: '', role: '', handles: [], backup: '' };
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

function isDatabaseList(value: unknown): value is DatabaseInfo[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null);
}

function isChoices(value: unknown): value is MappingChoices {
  return typeof value === 'object' && value !== null && CONTRACT_KEYS.every((key) => key in value);
}

function isDraft(value: unknown): value is BackOfficeDraft {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mapping' in value &&
    'reportsUrl' in value &&
    typeof value.reportsUrl === 'string'
  );
}

function isNext(value: unknown): value is { next: string } {
  return (
    typeof value === 'object' && value !== null && 'next' in value && typeof value.next === 'string'
  );
}

function fieldOptions(
  database: DatabaseInfo | undefined,
  kind: FieldKind,
  selected: string | null,
) {
  return (database?.fields ?? []).filter(
    (field) => COMPATIBLE[kind].includes(field.type) && (field.name === selected || field.name),
  );
}

export function SetUpBackOfficeStep({ view }: Props) {
  const [phase, setPhase] = useState<Phase>(view.draft ? 'done' : 'setup');
  const [draft, setDraft] = useState<BackOfficeDraft | null>(view.draft);
  const [databases, setDatabases] = useState<DatabaseInfo[] | null>(null);
  const [choices, setChoices] = useState<MappingChoices>(emptyChoices);
  const [addMissing, setAddMissing] = useState(true);
  const [loadingText, setLoadingText] = useState('');
  const [error, setError] = useState('');
  const [teamError, setTeamError] = useState('');
  const [team, setTeam] = useState<StaffDraft[]>([emptyStaff()]);
  const [checkedRules, setCheckedRules] = useState<string[]>(view.rules);
  const [showTeamForm, setShowTeamForm] = useState(!view.draft?.team);
  const [teamSaved, setTeamSaved] = useState(Boolean(view.draft?.team));

  useEffect(() => {
    if (phase === 'setup' && view.notion && databases === null) void discover();
  }, [phase, view.notion, databases]);

  async function discover() {
    setError('');
    setLoadingText('Looking inside your Notion page…');
    try {
      const response = await fetch('/api/onboarding/back-office/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not inspect your Notion page.'));
        return;
      }
      const result: unknown = await response.json();
      if (
        typeof result !== 'object' ||
        result === null ||
        !('databases' in result) ||
        !isDatabaseList(result.databases)
      ) {
        setError('Notion returned an unexpected response. Try again.');
        return;
      }
      setDatabases(result.databases);
    } catch {
      setError('We could not reach Notion. Check your connection and try again.');
    } finally {
      setLoadingText('');
    }
  }

  async function applySetup(
    body: { mode: 'create' } | { mode: 'map'; choices: MappingChoices; addMissing: boolean },
  ) {
    setError('');
    setLoadingText(body.mode === 'create' ? 'Creating in Notion…' : 'Saving in Notion…');
    try {
      const response = await fetch('/api/onboarding/back-office/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not set up your back office.'));
        return;
      }
      const result: unknown = await response.json();
      if (!isDraft(result)) {
        setError('Notion returned an unexpected response. Try again.');
        return;
      }
      setDraft(result);
      setPhase('done');
    } catch {
      setError('We could not reach Notion. Check your connection and try again.');
    } finally {
      setLoadingText('');
    }
  }

  async function startMapping() {
    setError('');
    setLoadingText('Matching your databases…');
    try {
      const response = await fetch('/api/onboarding/back-office/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ databases }),
      });
      if (!response.ok) {
        setChoices(emptyChoices());
        setError(
          await responseError(response, 'We could not suggest a mapping. You can map it by hand.'),
        );
        setPhase('mapping');
        return;
      }
      const result: unknown = await response.json();
      if (
        typeof result !== 'object' ||
        result === null ||
        !('choices' in result) ||
        !isChoices(result.choices)
      ) {
        setChoices(emptyChoices());
        setError('The suggestions were unexpected. You can map it by hand.');
      } else {
        setChoices(result.choices);
      }
      setPhase('mapping');
    } catch {
      setChoices(emptyChoices());
      setError('We could not reach the matching service. You can map it by hand.');
      setPhase('mapping');
    } finally {
      setLoadingText('');
    }
  }

  async function saveTeam() {
    setTeamError('');
    setLoadingText('Writing to Notion…');
    try {
      const response = await fetch('/api/onboarding/back-office/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staff: team, rules: checkedRules }),
      });
      if (!response.ok) {
        setTeamError(await responseError(response, 'We could not write your team to Notion.'));
        return;
      }
      const result: unknown = await response.json();
      if (!isDraft(result)) {
        setTeamError('Notion returned an unexpected response. Try again.');
        return;
      }
      setDraft(result);
      setTeamSaved(true);
      setShowTeamForm(false);
      setTeam([emptyStaff()]);
    } catch {
      setTeamError('We could not reach Notion. Check your connection and try again.');
    } finally {
      setLoadingText('');
    }
  }

  async function continueSetup() {
    setTeamError('');
    setLoadingText('');
    try {
      const response = await fetch('/api/onboarding/back-office/continue', { method: 'POST' });
      if (!response.ok) {
        setTeamError(await responseError(response, 'We could not continue. Try again.'));
        return;
      }
      const result: unknown = await response.json();
      if (!isNext(result) || !result.next) {
        setTeamError('We could not find the next onboarding step. Try again.');
        return;
      }
      window.location.assign(result.next);
    } catch {
      setTeamError('We could not continue. Check your connection and try again.');
    }
  }

  function changeChoice(key: ContractKey, patch: Partial<MappingChoice>) {
    setChoices((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
  }

  function changeField(key: ContractKey, fieldKey: string, value: string | null) {
    changeChoice(key, { fields: { ...choices[key].fields, [fieldKey]: value } });
  }

  function changeStatus(status: string, value: string | null) {
    changeChoice('requests', { statuses: { ...choices.requests.statuses, [status]: value } });
  }

  function updateStaff(index: number, patch: Partial<StaffDraft>) {
    setTeam((current) =>
      current.map((person, personIndex) =>
        personIndex === index ? { ...person, ...patch } : person,
      ),
    );
  }

  const notion = view.notion;

  return (
    <Card className="mx-auto w-full max-w-5xl">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Set up back office</CardTitle>
        <CardDescription>
          {notion ? (
            <>
              Your team works in Notion, inside{' '}
              <a
                className="underline underline-offset-2"
                href={notion.pageUrl}
                target="_blank"
                rel="noreferrer"
              >
                {notion.pageTitle}
              </a>
              . We create or map four databases there.
            </>
          ) : (
            'Connect Notion before setting up your back office.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {!notion ? (
          <Alert>
            <AlertDescription>
              Connect Notion first.{' '}
              <Link className="underline underline-offset-2" href="/onboarding/connect_notion">
                Go to Connect Notion.
              </Link>
            </AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {phase === 'setup' ? (
          <SetupPhase
            databases={databases}
            loadingText={loadingText}
            onRetry={discover}
            onCreate={() => void applySetup({ mode: 'create' })}
            onMap={() => void startMapping()}
          />
        ) : null}
        {phase === 'mapping' && databases ? (
          <MappingPhase
            addMissing={addMissing}
            choices={choices}
            databases={databases}
            loadingText={loadingText}
            onAddMissing={setAddMissing}
            onBack={() => {
              setError('');
              setPhase('setup');
            }}
            onChangeChoice={changeChoice}
            onChangeField={changeField}
            onChangeStatus={changeStatus}
            onSave={() => void applySetup({ mode: 'map', choices, addMissing })}
          />
        ) : null}
        {phase === 'done' && draft ? (
          <DonePhase
            checkedRules={checkedRules}
            draft={draft}
            loadingText={loadingText}
            onChangeRules={setCheckedRules}
            onChangeSetup={() => {
              setDatabases(null);
              setError('');
              setShowTeamForm(true);
              setTeamSaved(false);
              setTeam([emptyStaff()]);
              setPhase('setup');
            }}
            onContinue={() => void continueSetup()}
            onSaveTeam={() => void saveTeam()}
            onSetShowTeamForm={setShowTeamForm}
            onSetTeam={setTeam}
            onTeamError={setTeamError}
            rules={view.rules}
            showTeamForm={showTeamForm}
            team={team}
            teamError={teamError}
            teamSaved={teamSaved}
            updateStaff={updateStaff}
          />
        ) : null}
        {loadingText ? <p className="text-sm text-muted-foreground">{loadingText}</p> : null}
      </CardContent>
    </Card>
  );
}

function SetupPhase({
  databases,
  loadingText,
  onCreate,
  onMap,
  onRetry,
}: {
  databases: DatabaseInfo[] | null;
  loadingText: string;
  onCreate: () => void;
  onMap: () => void;
  onRetry: () => void;
}) {
  if (loadingText && databases === null)
    return <p className="text-sm text-muted-foreground">{loadingText}</p>;
  if (databases === null)
    return (
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    );
  if (databases.length === 0) {
    return (
      <section className="space-y-5 rounded-lg border bg-muted/20 p-5">
        <div>
          <h2 className="font-medium">A fresh back office</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            We will create these parts next to a Reports page.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {CONTRACT_KEYS.map((key) => (
            <div key={key} className="rounded-md border bg-background p-3">
              <p className="font-medium">{CONTRACT[key].title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{CONTRACT[key].purpose}</p>
            </div>
          ))}
          <div className="rounded-md border bg-background p-3">
            <p className="font-medium">Reports page</p>
            <p className="mt-1 text-sm text-muted-foreground">Briefs and reports for your team.</p>
          </div>
        </div>
        <Button onClick={onCreate}>Create my back office</Button>
      </section>
    );
  }
  return (
    <section className="space-y-5 rounded-lg border bg-muted/20 p-5">
      <div>
        <h2 className="font-medium">
          We found {databases.length} database{databases.length === 1 ? '' : 's'}
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {databases.map((database) => (
            <li key={database.id}>{database.title}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button onClick={onMap}>Use my existing databases</Button>
        <Button variant="outline" onClick={onCreate}>
          Create fresh ones next to them
        </Button>
      </div>
    </section>
  );
}

function MappingPhase({
  addMissing,
  choices,
  databases,
  loadingText,
  onAddMissing,
  onBack,
  onChangeChoice,
  onChangeField,
  onChangeStatus,
  onSave,
}: {
  addMissing: boolean;
  choices: MappingChoices;
  databases: DatabaseInfo[];
  loadingText: string;
  onAddMissing: (value: boolean) => void;
  onBack: () => void;
  onChangeChoice: (key: ContractKey, patch: Partial<MappingChoice>) => void;
  onChangeField: (key: ContractKey, fieldKey: string, value: string | null) => void;
  onChangeStatus: (status: string, value: string | null) => void;
  onSave: () => void;
}) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-medium">Map your existing databases</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Each database and field can be used once. Anything left blank can be created if you
          approve it.
        </p>
      </div>
      {CONTRACT_KEYS.map((key) => (
        <MappingSection
          key={key}
          choices={choices}
          databases={databases}
          onChangeChoice={onChangeChoice}
          onChangeField={onChangeField}
          onChangeStatus={onChangeStatus}
          contractKey={key}
        />
      ))}
      <label className="flex items-start gap-3 text-sm">
        <Checkbox
          checked={addMissing}
          onChange={(event) => onAddMissing(event.currentTarget.checked)}
        />
        <span>
          Add missing fields and status values to my databases{' '}
          <span className="text-muted-foreground">(we never rename or delete yours)</span>
        </span>
      </label>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button disabled={Boolean(loadingText)} onClick={onSave}>
          {loadingText || 'Save mapping'}
        </Button>
      </div>
    </section>
  );
}

function MappingSection({
  choices,
  databases,
  onChangeChoice,
  onChangeField,
  onChangeStatus,
  contractKey,
}: {
  choices: MappingChoices;
  databases: DatabaseInfo[];
  onChangeChoice: (key: ContractKey, patch: Partial<MappingChoice>) => void;
  onChangeField: (key: ContractKey, fieldKey: string, value: string | null) => void;
  onChangeStatus: (status: string, value: string | null) => void;
  contractKey: ContractKey;
}) {
  const choice = choices[contractKey];
  const database = databases.find((item) => item.id === choice.databaseId);
  const usedDatabaseIds = Object.entries(choices)
    .filter(([key]) => key !== contractKey)
    .map(([, item]) => item.databaseId);
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <div>
        <h3 className="font-medium">{CONTRACT[contractKey].title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{CONTRACT[contractKey].purpose}</p>
      </div>
      <label className="block space-y-2 text-sm font-medium">
        Use database
        <Select
          value={choice.databaseId ?? ''}
          onChange={(event) =>
            onChangeChoice(contractKey, {
              databaseId: event.currentTarget.value || null,
              fields: {},
              statuses: {},
            })
          }
        >
          <option value="">Create a new one</option>
          {databases.map((item) => (
            <option key={item.id} value={item.id} disabled={usedDatabaseIds.includes(item.id)}>
              {item.title}
              {usedDatabaseIds.includes(item.id) ? ' (already used)' : ''}
            </option>
          ))}
        </Select>
      </label>
      {database ? (
        <div className="space-y-3 border-t pt-4">
          {contractFields(contractKey).map(([fieldKey, field]) => {
            const selected = choice.fields[fieldKey] ?? null;
            const usedFieldNames = Object.entries(choice.fields)
              .filter(([key]) => key !== fieldKey)
              .map(([, value]) => value);
            const options = fieldOptions(database, field.kind, selected);
            return (
              <div
                key={fieldKey}
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center"
              >
                <p className="text-sm">
                  {field.label}{' '}
                  {field.required ? <Badge variant="secondary">required</Badge> : null}
                </p>
                <Select
                  value={selected ?? ''}
                  onChange={(event) =>
                    onChangeField(contractKey, fieldKey, event.currentTarget.value || null)
                  }
                >
                  <option value="">Not mapped</option>
                  {options.map((option) => (
                    <option
                      key={option.name}
                      value={option.name}
                      disabled={usedFieldNames.includes(option.name)}
                    >
                      {option.name}
                      {usedFieldNames.includes(option.name) ? ' (already used)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            );
          })}
          {contractKey === 'requests' &&
          choice.fields.status &&
          database.fields.find((field) => field.name === choice.fields.status)?.options?.length ? (
            <div className="space-y-3 border-t pt-4">
              <h4 className="text-sm font-medium">Status values</h4>
              {STATUSES.map((status) => (
                <div key={status} className="grid gap-2 sm:grid-cols-2 sm:items-center">
                  <p className="text-sm">{status}</p>
                  <Select
                    value={choice.statuses[status] ?? ''}
                    onChange={(event) => onChangeStatus(status, event.currentTarget.value || null)}
                  >
                    <option value="">Missing</option>
                    {database.fields
                      .find((field) => field.name === choice.fields.status)
                      ?.options?.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                  </Select>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function DonePhase({
  checkedRules,
  draft,
  loadingText,
  onChangeRules,
  onChangeSetup,
  onContinue,
  onSaveTeam,
  onSetShowTeamForm,
  onSetTeam,
  onTeamError,
  rules,
  showTeamForm,
  team,
  teamError,
  teamSaved,
  updateStaff,
}: {
  checkedRules: string[];
  draft: BackOfficeDraft;
  loadingText: string;
  onChangeRules: (rules: string[]) => void;
  onChangeSetup: () => void;
  onContinue: () => void;
  onSaveTeam: () => void;
  onSetShowTeamForm: (show: boolean) => void;
  onSetTeam: (team: StaffDraft[]) => void;
  onTeamError: (error: string) => void;
  rules: string[];
  showTeamForm: boolean;
  team: StaffDraft[];
  teamError: string;
  teamSaved: boolean;
  updateStaff: (index: number, patch: Partial<StaffDraft>) => void;
}) {
  return (
    <section className="space-y-8">
      <div className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-100">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
        <div className="space-y-3">
          <p className="font-medium">Your back office is ready in Notion</p>
          <div className="space-y-1 text-sm">
            {CONTRACT_KEYS.map((key) => (
              <p key={key}>
                <a
                  className="underline underline-offset-2"
                  href={draft.mapping[key].url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {draft.mapping[key].title}
                </a>{' '}
                <Badge variant="secondary">
                  {draft.mapping[key].created ? 'created' : 'yours'}
                </Badge>
              </p>
            ))}
            <p>
              <a
                className="underline underline-offset-2"
                href={draft.reportsUrl}
                target="_blank"
                rel="noreferrer"
              >
                Reports
              </a>
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <Button size="sm" variant="outline" onClick={onChangeSetup}>
          Change setup
        </Button>
        <p className="text-xs text-muted-foreground">
          Starting over moves the databases we created to Notion&apos;s trash.
        </p>
      </div>
      <section className="space-y-4 border-t pt-6">
        <div>
          <h2 className="text-lg font-medium">Who handles requests</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Names and emails go straight to Notion; Anlio keeps only the counts.
          </p>
        </div>
        {teamSaved && draft.team && !showTeamForm ? (
          <div className="rounded-lg border bg-muted/20 p-4 text-sm">
            {plural(draft.team.staff, 'person', 'people')} and{' '}
            {plural(draft.team.rules, 'rule', 'rules')} are in your Notion. Edit them there any
            time.
            <div className="mt-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onSetShowTeamForm(true);
                  onTeamError('');
                }}
              >
                Replace them
              </Button>
            </div>
          </div>
        ) : null}
        {showTeamForm ? (
          <TeamForm onSetTeam={onSetTeam} team={team} updateStaff={updateStaff} />
        ) : null}
      </section>
      {showTeamForm ? (
        <section className="space-y-4 border-t pt-6">
          <div>
            <h2 className="text-lg font-medium">Rules for Decision Rules</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose which rules should be written into Notion.
            </p>
          </div>
          {rules.length === 0 ? (
            <p className="text-sm text-muted-foreground">No rules from step 2.</p>
          ) : (
            <div className="space-y-3">
              {rules.map((rule) => (
                <label key={rule} className="flex items-start gap-3 text-sm">
                  <Checkbox
                    checked={checkedRules.includes(rule)}
                    onChange={(event) =>
                      onChangeRules(
                        event.currentTarget.checked
                          ? [...checkedRules, rule]
                          : checkedRules.filter((item) => item !== rule),
                      )
                    }
                  />
                  <span>{rule}</span>
                </label>
              ))}
            </div>
          )}
          <Button disabled={Boolean(loadingText)} onClick={onSaveTeam}>
            {loadingText || 'Save to Notion'}
          </Button>
        </section>
      ) : null}
      {teamError ? (
        <Alert variant="destructive">
          <AlertDescription>{teamError}</AlertDescription>
        </Alert>
      ) : null}
      <Button disabled={!draft.team || Boolean(loadingText)} onClick={onContinue}>
        Continue
      </Button>
    </section>
  );
}

function TeamForm({
  onSetTeam,
  team,
  updateStaff,
}: {
  onSetTeam: (team: StaffDraft[]) => void;
  team: StaffDraft[];
  updateStaff: (index: number, patch: Partial<StaffDraft>) => void;
}) {
  return (
    <div className="space-y-4">
      {team.map((person, index) => (
        <div key={index} className="space-y-4 rounded-lg border p-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">Person {index + 1}</p>
            {team.length > 1 ? (
              <Button
                aria-label={`Remove person ${index + 1}`}
                size="icon-sm"
                variant="ghost"
                onClick={() => onSetTeam(team.filter((_, personIndex) => personIndex !== index))}
              >
                <Trash2 />
              </Button>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium">
              Name
              <Input
                value={person.name}
                onChange={(event) => updateStaff(index, { name: event.currentTarget.value })}
              />
            </label>
            <label className="space-y-2 text-sm font-medium">
              Email
              <Input
                type="email"
                value={person.email}
                onChange={(event) => updateStaff(index, { email: event.currentTarget.value })}
              />
            </label>
            <label className="space-y-2 text-sm font-medium">
              Role
              <Input
                value={person.role}
                onChange={(event) => updateStaff(index, { role: event.currentTarget.value })}
              />
            </label>
            <label className="space-y-2 text-sm font-medium">
              Backup
              <Input
                value={person.backup}
                onChange={(event) => updateStaff(index, { backup: event.currentTarget.value })}
              />
            </label>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Handles</p>
            <div className="flex flex-wrap gap-2">
              {REQUEST_TYPES.map((requestType) => (
                <label
                  key={requestType}
                  className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm"
                >
                  <Checkbox
                    checked={person.handles.includes(requestType)}
                    onChange={(event) =>
                      updateStaff(index, {
                        handles: event.currentTarget.checked
                          ? [...person.handles, requestType]
                          : person.handles.filter((item) => item !== requestType),
                      })
                    }
                  />
                  {requestType}
                </label>
              ))}
            </div>
          </div>
        </div>
      ))}
      <Button
        variant="outline"
        disabled={team.length >= MAX_STAFF}
        onClick={() => onSetTeam([...team, emptyStaff()])}
      >
        <Plus />
        Add person
      </Button>
    </div>
  );
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}
